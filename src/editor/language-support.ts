import { completeAnyWord, autocompletion, type CompletionSource } from "@codemirror/autocomplete";
import { EditorState, type Extension } from "@codemirror/state";
import type { ExtensionService } from "../extensions/extension-service";
import type { LanguageConfiguration } from "../extensions/language-configuration";
import { indentationSupport } from "./indentation";
import { snippetCompletionSource } from "./snippet-completion";
import { textMateHighlighting } from "./textmate/highlighter";
import type { TextMateEngine } from "./textmate/engine";

const CLOSING_BRACKET_LINE = "[}\\])]";

export interface LanguageSupportContext {
    engine: TextMateEngine;
    extensions: ExtensionService;
    languageId: string;
    path: string;
}

// Everything language-specific in an editor: highlighting, comments, brackets, indentation, completion.
export async function buildLanguageSupport(context: LanguageSupportContext): Promise<Extension> {
    const { engine, extensions, languageId, path } = context;
    const [config, snippets] = await Promise.all([extensions.languageConfiguration(languageId), extensions.snippets(languageId)]);
    const sources: CompletionSource[] = [];
    const snippetSource = snippetCompletionSource(snippets, path, config);
    if (snippetSource !== null) {
        sources.push(snippetSource);
    }
    sources.push(completeAnyWord);

    return [
        textMateHighlighting(engine, extensions.languages.grammarScopeForLanguage(languageId)),
        EditorState.languageData.of(() => [languageData(config)]),
        indentationSupport(config),
        autocompletion({ override: sources, activateOnTyping: true }),
    ];
}

function languageData(config: LanguageConfiguration): Record<string, unknown> {
    const reindentPatterns = [CLOSING_BRACKET_LINE];
    if (config.decreaseIndent !== null) {
        // The language pattern anchors on leading whitespace itself; drop that so the combined pattern anchors once.
        reindentPatterns.push(`(?:${config.decreaseIndent.source.replace(/^\^\\s\*/, "")})`);
    }
    const data: Record<string, unknown> = {
        closeBrackets: { brackets: config.autoClosingOpeners },
        indentOnInput: new RegExp(`^\\s*(?:${reindentPatterns.join("|")})$`),
    };
    const commentTokens: Record<string, unknown> = {};
    if (config.lineComment !== null) {
        commentTokens["line"] = config.lineComment;
    }
    if (config.blockComment !== null) {
        commentTokens["block"] = config.blockComment;
    }
    data["commentTokens"] = commentTokens;
    return data;
}
