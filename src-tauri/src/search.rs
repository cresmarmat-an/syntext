use std::path::{Path, PathBuf};

use fancy_regex::{Regex, RegexBuilder};
use ignore::{DirEntry, WalkBuilder};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::fs::read_text_file;
use crate::workspace::path_to_string;

/*
    Workspace-wide file listing and search. Matching mirrors src/core/text-search.ts so the
    Search panel and the in-editor search agree: same escaping, whole-word wrapping, case
    handling, line splitting and UTF-16 offsets.
*/

// Files above this size are skipped by search; they are logs or generated data, not source.
pub const MAX_SEARCH_FILE_BYTES: u64 = 4 * 1024 * 1024;
// Upper bounds on what the frontend may ask for, so one call cannot exhaust memory.
pub const MAX_LIST_FILES: usize = 200_000;
pub const MAX_SEARCH_MATCHES: usize = 50_000;
// Guards against catastrophic backtracking in user-written patterns.
const REGEX_BACKTRACK_LIMIT: usize = 1_000_000;
const VCS_DIRECTORY: &str = ".git";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchOptions {
    pub query: String,
    pub is_regex: bool,
    pub match_case: bool,
    pub whole_word: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LineMatch {
    pub line: usize,
    pub start: usize,
    pub end: usize,
    pub line_text: String,
}

#[derive(Debug, Serialize)]
pub struct FileMatches {
    pub path: String,
    pub matches: Vec<LineMatch>,
}

#[derive(Debug, Serialize)]
pub struct SearchResult {
    pub files: Vec<FileMatches>,
    pub truncated: bool,
}

pub fn compile(options: &SearchOptions) -> AppResult<Regex> {
    if options.query.is_empty() {
        return Err(AppError::InvalidSearch("Enter text to search for.".into()));
    }
    let mut source = if options.is_regex {
        options.query.clone()
    } else {
        fancy_regex::escape(&options.query).into_owned()
    };
    if options.whole_word {
        source = format!("\\b(?:{source})\\b");
    }
    RegexBuilder::new(&source)
        .case_insensitive(!options.match_case)
        .backtrack_limit(REGEX_BACKTRACK_LIMIT)
        .build()
        .map_err(|error| AppError::InvalidSearch(format!("Invalid regular expression: {error}")))
}

// Splits on \r\n, \r and \n, like the frontend's /\r\n|\r|\n/.
fn split_lines(text: &str) -> impl Iterator<Item = &str> {
    let mut rest = Some(text);
    std::iter::from_fn(move || {
        let current = rest?;
        match current.find(['\r', '\n']) {
            Some(index) => {
                let separator_len = if current[index..].starts_with("\r\n") { 2 } else { 1 };
                rest = Some(&current[index + separator_len..]);
                Some(&current[..index])
            }
            None => {
                rest = None;
                Some(current)
            }
        }
    })
}

// Finds non-empty matches line by line, reporting 0-based UTF-16 offsets.
pub fn find_in_text(text: &str, pattern: &Regex, limit: usize) -> AppResult<Vec<LineMatch>> {
    let mut matches = Vec::new();
    for (index, line) in split_lines(text).enumerate() {
        if matches.len() >= limit {
            break;
        }
        // Offsets are converted incrementally so long lines with many matches stay linear.
        let mut byte_cursor = 0;
        let mut utf16_cursor = 0;
        for found in pattern.find_iter(line) {
            let found = found.map_err(|error| AppError::InvalidSearch(format!("Search stopped: {error}")))?;
            if found.start() == found.end() {
                continue;
            }
            utf16_cursor += utf16_len(&line[byte_cursor..found.start()]);
            let start = utf16_cursor;
            let end = start + utf16_len(found.as_str());
            byte_cursor = found.end();
            utf16_cursor = end;
            matches.push(LineMatch {
                line: index + 1,
                start,
                end,
                line_text: line.to_owned(),
            });
            if matches.len() >= limit {
                break;
            }
        }
    }
    Ok(matches)
}

fn utf16_len(text: &str) -> usize {
    text.chars().map(char::len_utf16).sum()
}

/*
    Walks the workspace honoring .gitignore and friends, like most editors' quick open.
    Hidden files stay visible because dotfiles are often edited; the .git folder never is.
*/
fn workspace_files(root: &Path) -> impl Iterator<Item = PathBuf> {
    WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .filter_entry(|entry: &DirEntry| entry.file_name() != VCS_DIRECTORY)
        .build()
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_some_and(|kind| kind.is_file()))
        .map(DirEntry::into_path)
}

// Paths that are not UTF-8 cannot round-trip through the frontend, so they are left out.
pub fn list_files(root: &Path, limit: usize) -> Vec<String> {
    workspace_files(root)
        .filter_map(|path| path.to_str().map(str::to_owned))
        .take(limit.min(MAX_LIST_FILES))
        .collect()
}

pub fn search(root: &Path, options: &SearchOptions, max_matches: usize) -> AppResult<SearchResult> {
    let pattern = compile(options)?;
    let budget = max_matches.min(MAX_SEARCH_MATCHES);
    let mut files = Vec::new();
    let mut found = 0;
    for path in workspace_files(root) {
        if found >= budget {
            return Ok(SearchResult { files, truncated: true });
        }
        // Binary, oversized and unreadable files are skipped rather than failing the search.
        let Ok(text) = read_text_file(&path, MAX_SEARCH_FILE_BYTES) else {
            continue;
        };
        let Ok(path) = path_to_string(&path) else {
            continue;
        };
        let matches = find_in_text(&text, &pattern, budget - found)?;
        if !matches.is_empty() {
            found += matches.len();
            files.push(FileMatches { path, matches });
        }
    }
    Ok(SearchResult {
        files,
        truncated: found >= budget,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn options(query: &str) -> SearchOptions {
        SearchOptions {
            query: query.into(),
            is_regex: false,
            match_case: false,
            whole_word: false,
        }
    }

    fn find(text: &str, options: &SearchOptions) -> Vec<(usize, usize, usize)> {
        let pattern = compile(options).expect("compiles");
        find_in_text(text, &pattern, usize::MAX)
            .expect("search")
            .into_iter()
            .map(|found| (found.line, found.start, found.end))
            .collect()
    }

    #[test]
    fn rejects_empty_queries_and_bad_patterns() {
        assert!(compile(&options("")).is_err());
        let bad = SearchOptions {
            is_regex: true,
            ..options("(")
        };
        assert!(matches!(compile(&bad), Err(AppError::InvalidSearch(_))));
    }

    #[test]
    fn plain_queries_are_literal_and_case_insensitive() {
        assert_eq!(find("a.b axb\nA.B", &options("a.b")), vec![(1, 0, 3), (2, 0, 3)]);
        let exact = SearchOptions {
            match_case: true,
            ..options("a.b")
        };
        assert_eq!(find("a.b A.B", &exact), vec![(1, 0, 3)]);
    }

    #[test]
    fn whole_word_and_regex() {
        let whole = SearchOptions {
            whole_word: true,
            ..options("cat")
        };
        assert_eq!(find("cat concat cat", &whole), vec![(1, 0, 3), (1, 11, 14)]);
        let regex = SearchOptions {
            is_regex: true,
            ..options(r"\d+")
        };
        assert_eq!(find("a1 b22", &regex), vec![(1, 1, 2), (1, 4, 6)]);
    }

    #[test]
    fn skips_empty_matches() {
        let regex = SearchOptions {
            is_regex: true,
            ..options("x*")
        };
        assert_eq!(find("axxb", &regex), vec![(1, 1, 3)]);
    }

    #[test]
    fn reports_utf16_offsets_and_all_line_endings() {
        // The emoji is two UTF-16 units, so the match starts at 3, not 2.
        assert_eq!(find("a\u{1F600}b x", &options("b")), vec![(1, 3, 4)]);
        assert_eq!(
            find("x\r\ny\rx\nx", &options("x")),
            vec![(1, 0, 1), (3, 0, 1), (4, 0, 1)]
        );
    }

    #[test]
    fn searches_workspace_and_truncates() {
        let dir = tempfile::tempdir().expect("temp dir");
        fs::write(dir.path().join("a.txt"), "needle\nneedle").expect("write");
        fs::write(dir.path().join("b.bin"), [b'n', 0, b'e']).expect("write");
        fs::create_dir(dir.path().join(".git")).expect("mkdir");
        fs::write(dir.path().join(".git").join("HEAD"), "needle").expect("write");
        let result = search(dir.path(), &options("needle"), 10).expect("search");
        assert_eq!(result.files.len(), 1);
        assert_eq!(result.files[0].matches.len(), 2);
        assert!(!result.truncated);
        let limited = search(dir.path(), &options("needle"), 1).expect("search");
        assert!(limited.truncated);
        assert_eq!(limited.files[0].matches.len(), 1);
    }

    #[test]
    fn lists_files_without_vcs_folder() {
        let dir = tempfile::tempdir().expect("temp dir");
        fs::write(dir.path().join(".env.example"), "").expect("write");
        fs::create_dir(dir.path().join(".git")).expect("mkdir");
        fs::write(dir.path().join(".git").join("config"), "").expect("write");
        let files = list_files(dir.path(), 10);
        assert_eq!(files.len(), 1);
        assert!(files[0].ends_with(".env.example"));
    }
}
