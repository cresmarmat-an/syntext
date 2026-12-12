import { parseJsonc } from "../core/jsonc";

// The subset of VS Code's language-configuration.json layout that the editor applies.
export interface LanguageConfiguration {
    lineComment: string | null;
    blockComment: { open: string; close: string } | null;
    // Opening characters that auto-close, e.g. "(" "[" "{" "'" '"'.
    autoClosingOpeners: string[];
    // A line matching this indents the next line one level deeper.
    increaseIndent: RegExp | null;
    // A line matching this is moved one level out.
    decreaseIndent: RegExp | null;
}

export const EMPTY_LANGUAGE_CONFIGURATION: LanguageConfiguration = {
    lineComment: null,
    blockComment: null,
    autoClosingOpeners: ["(", "[", "{", "'", '"'],
    increaseIndent: null,
    decreaseIndent: null,
};

export function parseLanguageConfiguration(text: string): LanguageConfiguration {
    const raw = parseJsonc(text);
    if (typeof raw !== "object" || raw === null) {
        return EMPTY_LANGUAGE_CONFIGURATION;
    }
    const record = raw as Record<string, unknown>;
    const comments = typeof record["comments"] === "object" && record["comments"] !== null ? (record["comments"] as Record<string, unknown>) : {};

    const lineComment = typeof comments["lineComment"] === "string" ? comments["lineComment"] : null;
    const block = comments["blockComment"];
    const blockComment =
        Array.isArray(block) && typeof block[0] === "string" && typeof block[1] === "string" ? { open: block[0], close: block[1] } : null;

    const indentation = typeof record["indentationRules"] === "object" && record["indentationRules"] !== null ? (record["indentationRules"] as Record<string, unknown>) : {};

    return {
        lineComment,
        blockComment,
        autoClosingOpeners: parseAutoClosingOpeners(record["autoClosingPairs"]),
        increaseIndent: compilePattern(indentation["increaseIndentPattern"]),
        decreaseIndent: compilePattern(indentation["decreaseIndentPattern"]),
    };
}

function compilePattern(value: unknown): RegExp | null {
    if (typeof value !== "string") {
        return null;
    }
    try {
        return new RegExp(value);
    } catch {
        // Oniguruma-only syntax that JavaScript cannot compile: the rule is skipped.
        return null;
    }
}

function parseAutoClosingOpeners(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return EMPTY_LANGUAGE_CONFIGURATION.autoClosingOpeners;
    }
    const openers = new Set<string>();
    for (const pair of value) {
        const open = Array.isArray(pair) ? pair[0] : typeof pair === "object" && pair !== null ? (pair as Record<string, unknown>)["open"] : undefined;
        // CodeMirror's closeBrackets handles single-character openers only.
        if (typeof open === "string" && open.length === 1) {
            openers.add(open);
        }
    }
    return [...openers];
}
