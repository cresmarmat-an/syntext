/*
    Converts VS Code snippet bodies (TextMate snippet syntax) to the CodeMirror template format.

    Supported: $1, ${1}, ${1:default} (nested defaults are flattened), ${1|a,b|} (first choice),
    $0, variables ($NAME, ${NAME}, ${NAME:default}) and backslash escapes.
    Regex transforms (${1/(.*)/$1/}) are reduced to their tab stop.
    CodeMirror treats literal braces as placeholder syntax, so they are escaped.
*/

export type SnippetVariableResolver = (name: string) => string | undefined;

interface ParserState {
    readonly text: string;
    index: number;
    readonly resolveVariable: SnippetVariableResolver;
}

export function convertSnippetBody(body: string, resolveVariable: SnippetVariableResolver): string {
    const state: ParserState = { text: body, index: 0, resolveVariable };
    return parseSequence(state, null);
}

function parseSequence(state: ParserState, terminator: "}" | null): string {
    let output = "";
    while (state.index < state.text.length) {
        const char = state.text.charAt(state.index);
        if (terminator !== null && char === terminator) {
            return output;
        }
        if (char === "\\") {
            const escaped = state.text.charAt(state.index + 1);
            state.index += 2;
            output += escapeLiteral(escaped);
        } else if (char === "$") {
            output += parseDollar(state);
        } else {
            state.index += 1;
            output += escapeLiteral(char);
        }
    }
    return output;
}

function parseDollar(state: ParserState): string {
    const rest = state.text.slice(state.index + 1);

    const bareTabStop = /^(\d+)/.exec(rest);
    if (bareTabStop?.[1] !== undefined) {
        state.index += 1 + bareTabStop[1].length;
        return `\${${bareTabStop[1]}}`;
    }

    const bareVariable = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(rest);
    if (bareVariable?.[1] !== undefined) {
        state.index += 1 + bareVariable[1].length;
        return escapeLiteral(state.resolveVariable(bareVariable[1]) ?? "");
    }

    if (rest.startsWith("{")) {
        return parseBraced(state);
    }

    state.index += 1;
    return "$";
}

function parseBraced(state: ParserState): string {
    // Skip "${".
    state.index += 2;
    const head = /^(\d+|[A-Za-z_][A-Za-z0-9_]*)/.exec(state.text.slice(state.index));
    if (head?.[1] === undefined) {
        // Not a placeholder: keep it as literal text.
        return "\\$\\{";
    }
    const name = head[1];
    const isTabStop = /^\d+$/.test(name);
    state.index += name.length;
    const separator = state.text.charAt(state.index);

    let defaultText = "";
    if (separator === ":") {
        state.index += 1;
        defaultText = parseSequence(state, "}");
    } else if (separator === "|") {
        defaultText = parseChoice(state);
    } else if (separator === "/") {
        skipTransform(state);
    }
    // Consume the closing brace when present.
    if (state.text.charAt(state.index) === "}") {
        state.index += 1;
    }

    if (isTabStop) {
        return defaultText.length > 0 ? `\${${name}:${flattenPlaceholders(defaultText)}}` : `\${${name}}`;
    }
    const value = state.resolveVariable(name);
    return value !== undefined ? escapeLiteral(value) : defaultText;
}

function parseChoice(state: ParserState): string {
    const end = state.text.indexOf("|", state.index + 1);
    if (end < 0) {
        state.index = state.text.length;
        return "";
    }
    const options = state.text.slice(state.index + 1, end).split(",");
    state.index = end + 1;
    return escapeLiteral(options[0] ?? "");
}

function skipTransform(state: ParserState): void {
    let slashes = 0;
    while (state.index < state.text.length && slashes < 3) {
        const char = state.text.charAt(state.index);
        if (char === "\\") {
            state.index += 2;
            continue;
        }
        if (char === "/") {
            slashes += 1;
        }
        state.index += 1;
    }
    // Skip regex flags up to the closing brace.
    while (state.index < state.text.length && state.text.charAt(state.index) !== "}") {
        state.index += 1;
    }
}

// CodeMirror placeholders cannot nest, so nested fields inside a default keep only their text.
function flattenPlaceholders(text: string): string {
    let previous = "";
    let current = text;
    while (previous !== current) {
        previous = current;
        current = current.replace(/\$\{\d+(?::((?:\\.|[^{}\\])*))?\}/g, (_match: string, inner: string | undefined) => inner ?? "");
    }
    return current;
}

function escapeLiteral(text: string): string {
    return text.replace(/[{}]/g, (brace) => `\\${brace}`);
}
