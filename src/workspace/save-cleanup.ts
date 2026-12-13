import type { ChangeSpec, Text } from "@codemirror/state";

export interface SaveCleanupOptions {
    trimTrailingWhitespace: boolean;
    insertFinalNewline: boolean;
}

const TRAILING_WHITESPACE = /[ \t]+$/;

/*
    The edits the "trim trailing whitespace" and "end files with a newline" settings make before
    a save. Positions are in the document as it is now; an empty list means nothing to change.
*/
export function saveCleanupChanges(doc: Text, options: SaveCleanupOptions): ChangeSpec[] {
    const changes: ChangeSpec[] = [];
    let lastLineEmptyAfterTrim = doc.line(doc.lines).length === 0;
    if (options.trimTrailingWhitespace) {
        for (let number = 1; number <= doc.lines; number++) {
            const line = doc.line(number);
            const trailing = TRAILING_WHITESPACE.exec(line.text);
            if (trailing !== null) {
                changes.push({ from: line.from + trailing.index, to: line.to });
                if (number === doc.lines) {
                    lastLineEmptyAfterTrim = trailing.index === 0;
                }
            }
        }
    }
    // An empty file stays empty rather than becoming a single line break.
    const emptyAfterTrim = doc.lines === 1 && lastLineEmptyAfterTrim;
    if (options.insertFinalNewline && !lastLineEmptyAfterTrim && !emptyAfterTrim) {
        changes.push({ from: doc.length, insert: "\n" });
    }
    return changes;
}
