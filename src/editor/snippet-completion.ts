import { snippetCompletion, type Completion, type CompletionContext, type CompletionResult, type CompletionSource } from "@codemirror/autocomplete";
import { basename, dirname, extname } from "../core/paths";
import { convertSnippetBody } from "../core/snippet-syntax";
import type { LanguageConfiguration } from "../extensions/language-configuration";
import type { SnippetDefinition } from "../extensions/snippets";

const SNIPPET_PREFIX_PATTERN = /[\w$@#.-]+/;
const SNIPPET_VALID_FOR = /^[\w$@#.-]*$/;

// Values for the snippet variables authors can use, e.g. $TM_FILENAME or $CURRENT_YEAR.
function variableResolver(path: string, config: LanguageConfiguration, now: Date): (name: string) => string | undefined {
    const pad = (value: number): string => String(value).padStart(2, "0");
    const name = basename(path);
    const values: Record<string, string> = {
        TM_FILENAME: name,
        TM_FILENAME_BASE: name.slice(0, name.length - extname(name).length),
        TM_DIRECTORY: dirname(path),
        TM_FILEPATH: path,
        TM_SELECTED_TEXT: "",
        CURRENT_YEAR: String(now.getFullYear()),
        CURRENT_MONTH: pad(now.getMonth() + 1),
        CURRENT_DATE: pad(now.getDate()),
        CURRENT_HOUR: pad(now.getHours()),
        CURRENT_MINUTE: pad(now.getMinutes()),
        LINE_COMMENT: config.lineComment ?? "",
        BLOCK_COMMENT_START: config.blockComment?.open ?? "",
        BLOCK_COMMENT_END: config.blockComment?.close ?? "",
    };
    return (variable) => values[variable];
}

export function snippetCompletionSource(snippets: readonly SnippetDefinition[], path: string, config: LanguageConfiguration): CompletionSource | null {
    if (snippets.length === 0) {
        return null;
    }
    const resolve = variableResolver(path, config, new Date());
    const options: Completion[] = snippets.flatMap((snippet) => {
        const template = convertSnippetBody(snippet.body, resolve);
        return snippet.prefixes.map((prefix) => snippetCompletion(template, { label: prefix, detail: snippet.label, info: snippet.description, type: "snippet" }));
    });
    return (context: CompletionContext): CompletionResult | null => {
        const word = context.matchBefore(SNIPPET_PREFIX_PATTERN);
        if (word === null || (word.from === word.to && !context.explicit)) {
            return null;
        }
        return { from: word.from, options, validFor: SNIPPET_VALID_FOR };
    };
}
