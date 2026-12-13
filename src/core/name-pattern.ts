import { pathSegments, relativePath } from "./paths";

export type NameMatcher = (name: string) => boolean;

function patternToRegExp(pattern: string): RegExp {
    let source = "";
    for (const character of pattern) {
        if (character === "*") {
            source += ".*";
        } else if (character === "?") {
            source += ".";
        } else {
            source += character.replace(/[.+^${}()|[\]\\]/g, "\\$&");
        }
    }
    // File systems on Windows and macOS ignore case, so Thumbs.db also hides THUMBS.DB.
    return new RegExp(`^${source}$`, "iu");
}

/*
    Builds a test for file and folder names from patterns like ".git" or "*.log", where * matches
    any run of characters and ? one character. Patterns match a single name, never a path.
*/
export function compileNameMatcher(patterns: readonly string[]): NameMatcher {
    const expressions = patterns.filter((pattern) => pattern.length > 0).map(patternToRegExp);
    if (expressions.length === 0) {
        return () => false;
    }
    return (name) => expressions.some((expression) => expression.test(name));
}

// True when the path, or any folder it sits in below `root`, has a matching name.
export function isHiddenPath(root: string, path: string, matches: NameMatcher): boolean {
    return pathSegments(relativePath(root, path)).some(matches);
}
