import { EditorSelection, type ChangeSpec, type EditorState, type SelectionRange, type TransactionSpec } from "@codemirror/state";
import { indentUnit } from "@codemirror/language";

// The part of an editor view these commands use, so they also run on a bare state in tests.
export interface EditableText {
    readonly state: EditorState;
    dispatch(spec: TransactionSpec): void;
}

// A rewrite of whole lines: gets the lines' text and returns their replacement.
type LinesRewrite = (lines: readonly string[]) => string[];

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function sortLines(lines: readonly string[], descending = false): string[] {
    const sorted = [...lines].sort((a, b) => collator.compare(a, b));
    return descending ? sorted.reverse() : sorted;
}

// Keeps the first of each repeated line, in the original order.
export function removeDuplicateLines(lines: readonly string[]): string[] {
    return [...new Set(lines)];
}

export function trimTrailingWhitespace(lines: readonly string[]): string[] {
    return lines.map((line) => line.replace(/[ \t]+$/, ""));
}

// Joins lines with one space, dropping the indentation of every line after the first.
export function joinLines(lines: readonly string[]): string[] {
    const [first = "", ...rest] = lines;
    const joined = rest.reduce((text, line) => {
        const trimmed = line.trimStart();
        return trimmed.length === 0 ? text : `${text.trimEnd()} ${trimmed}`;
    }, first);
    return [joined];
}

export function toTitleCase(text: string): string {
    return text.toLowerCase().replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_match, before: string, letter: string) => before + letter.toUpperCase());
}

/*
    Lays out JSON text with the editor's indentation. Returns null when the text is not plain
    JSON (for example JSON with comments), so a caller can say why nothing changed.
*/
export function formatJson(text: string, indent: string): string | null {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        return null;
    }
    const lineBreak = text.includes("\r\n") ? "\r\n" : "\n";
    const formatted = JSON.stringify(value, null, indent);
    return (lineBreak === "\n" ? formatted : formatted.replace(/\n/g, lineBreak)) + lineBreak;
}

/*
    Applies `rewrite` to the lines that the selections touch. With nothing selected it works on
    the whole file, because sorting or cleaning a single line is rarely what is meant.
    Joining is the exception: it needs at least the cursor's line and the one after it.
*/
export function rewriteLines(view: EditableText, rewrite: LinesRewrite, wholeFileWhenEmpty = true): boolean {
    const { state } = view;
    const blocks = lineBlocks(state, wholeFileWhenEmpty);
    const changes: ChangeSpec[] = [];
    for (const block of blocks) {
        const lines: string[] = [];
        for (let number = block.first; number <= block.last; number += 1) {
            lines.push(state.doc.line(number).text);
        }
        const from = state.doc.line(block.first).from;
        const to = state.doc.line(block.last).to;
        const insert = rewrite(lines).join(state.lineBreak);
        if (insert !== state.sliceDoc(from, to)) {
            changes.push({ from, to, insert });
        }
    }
    if (changes.length === 0) {
        return false;
    }
    view.dispatch({ changes, userEvent: "input.rewrite", scrollIntoView: true });
    return true;
}

export function joinSelectedLines(view: EditableText): boolean {
    const { state } = view;
    const changes: ChangeSpec[] = [];
    for (const block of lineBlocks(state, false)) {
        const last = block.last > block.first ? block.last : Math.min(block.first + 1, state.doc.lines);
        if (last === block.first) {
            continue;
        }
        const lines: string[] = [];
        for (let number = block.first; number <= last; number += 1) {
            lines.push(state.doc.line(number).text);
        }
        changes.push({ from: state.doc.line(block.first).from, to: state.doc.line(last).to, insert: joinLines(lines)[0] ?? "" });
    }
    if (changes.length === 0) {
        return false;
    }
    view.dispatch({ changes, userEvent: "input.rewrite" });
    return true;
}

// Rewrites each selection's text; an empty selection works on the word at the cursor.
export function rewriteSelections(view: EditableText, rewrite: (text: string) => string): boolean {
    const { state } = view;
    const result = state.changeByRange((range) => {
        const target = range.empty ? (state.wordAt(range.head) ?? range) : range;
        const insert = rewrite(state.sliceDoc(target.from, target.to));
        return {
            changes: { from: target.from, to: target.to, insert },
            range: range.empty ? range : EditorSelection.range(target.from, target.from + insert.length),
        };
    });
    view.dispatch({ ...result, userEvent: "input.rewrite" });
    return true;
}

// Formats the whole file as JSON. False when it is not plain JSON.
export function formatJsonDocument(view: EditableText): boolean {
    const { state } = view;
    const text = state.doc.toString();
    const formatted = formatJson(text, state.facet(indentUnit));
    if (formatted === null) {
        return false;
    }
    if (formatted !== text) {
        view.dispatch({ changes: { from: 0, to: state.doc.length, insert: formatted }, userEvent: "input.format" });
    }
    return true;
}

interface LineBlock {
    first: number;
    last: number;
}

// The line ranges the selections cover, merged where they touch.
function lineBlocks(state: EditorState, wholeFileWhenEmpty: boolean): LineBlock[] {
    const ranges = state.selection.ranges;
    if (wholeFileWhenEmpty && ranges.every((range) => range.empty)) {
        return [{ first: 1, last: state.doc.lines }];
    }
    const blocks: LineBlock[] = [];
    for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
        const block = blockOf(state, range);
        const previous = blocks[blocks.length - 1];
        if (previous !== undefined && block.first <= previous.last + 1) {
            previous.last = Math.max(previous.last, block.last);
        } else {
            blocks.push(block);
        }
    }
    return blocks;
}

function blockOf(state: EditorState, range: SelectionRange): LineBlock {
    const first = state.doc.lineAt(range.from).number;
    let last = state.doc.lineAt(range.to).number;
    // A selection that ends at the very start of a line does not include that line.
    if (last > first && state.doc.line(last).from === range.to) {
        last -= 1;
    }
    return { first, last };
}
