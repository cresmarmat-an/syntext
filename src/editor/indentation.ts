import { foldService, indentService, type IndentContext } from "@codemirror/language";
import type { EditorState, Extension } from "@codemirror/state";
import type { LanguageConfiguration } from "../extensions/language-configuration";

/*
    TextMate grammars carry no structure, so indentation and folding are derived from the text:
    a line ending with an opening bracket (or matching the language's increaseIndentPattern)
    indents the next line, and a block folds while the following lines are indented deeper.
*/

const OPENING_BRACKET_AT_END = /[{[(]\s*$/;
const CLOSING_BRACKET_AT_START = /^\s*[}\])]/;
// Folding scans at most this many lines below a header line, so huge flat files stay fast.
const MAX_FOLD_SCAN_LINES = 5_000;

function leadingColumns(text: string, tabSize: number): number {
    let column = 0;
    for (const char of text) {
        if (char === " ") {
            column++;
        } else if (char === "\t") {
            column += tabSize - (column % tabSize);
        } else {
            break;
        }
    }
    return column;
}

function isBlank(text: string): boolean {
    return text.trim().length === 0;
}

function computeIndent(context: IndentContext, pos: number, config: LanguageConfiguration): number | null {
    const after = context.lineAt(pos, 1);
    let previous = context.lineAt(pos, -1);
    // Without a simulated line break, pos is the start of the line being indented.
    if (previous.from === after.from && pos === after.from) {
        if (previous.from === 0) {
            return 0;
        }
        previous = context.lineAt(previous.from - 1, -1);
    }
    while (isBlank(previous.text) && previous.from > 0) {
        previous = context.lineAt(previous.from - 1, -1);
    }

    const tabSize = context.state.tabSize;
    let indent = leadingColumns(previous.text, tabSize);
    if (OPENING_BRACKET_AT_END.test(previous.text) || config.increaseIndent?.test(previous.text) === true) {
        indent += context.unit;
    }
    const followingText = after.text.slice(Math.max(0, pos - after.from));
    if (CLOSING_BRACKET_AT_START.test(followingText) || config.decreaseIndent?.test(followingText) === true) {
        indent -= context.unit;
    }
    return Math.max(0, indent);
}

function indentationFold(state: EditorState, lineStart: number): { from: number; to: number } | null {
    const doc = state.doc;
    const header = doc.lineAt(lineStart);
    if (isBlank(header.text)) {
        return null;
    }
    const headerIndent = leadingColumns(header.text, state.tabSize);
    const lastLine = Math.min(doc.lines, header.number + MAX_FOLD_SCAN_LINES);
    let end: number | null = null;
    for (let number = header.number + 1; number <= lastLine; number++) {
        const line = doc.line(number);
        if (isBlank(line.text)) {
            continue;
        }
        if (leadingColumns(line.text, state.tabSize) <= headerIndent) {
            break;
        }
        end = line.to;
    }
    return end === null ? null : { from: header.to, to: end };
}

export function indentationSupport(config: LanguageConfiguration): Extension {
    return [indentService.of((context, pos) => computeIndent(context, pos, config)), foldService.of((state, lineStart) => indentationFold(state, lineStart))];
}
