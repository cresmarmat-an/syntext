import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import { indentUnit } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import {
    type EditableText,
    formatJson,
    formatJsonDocument,
    joinLines,
    joinSelectedLines,
    removeDuplicateLines,
    rewriteLines,
    rewriteSelections,
    sortLines,
    toTitleCase,
    trimTrailingWhitespace,
} from "./text-transforms";

function viewOf(doc: string, selection: EditorSelection = EditorSelection.single(0)): EditableText {
    let state = EditorState.create({ doc, selection, extensions: [indentUnit.of("  "), EditorState.allowMultipleSelections.of(true)] });
    return {
        get state() {
            return state;
        },
        dispatch(spec: TransactionSpec) {
            state = state.update(spec).state;
        },
    };
}

describe("line rewrites", () => {
    it("sorts naturally, so file10 comes after file2", () => {
        expect(sortLines(["file10", "File2", "apple"])).toEqual(["apple", "File2", "file10"]);
        expect(sortLines(["a", "c", "b"], true)).toEqual(["c", "b", "a"]);
    });

    it("drops repeated lines, keeping the first", () => {
        expect(removeDuplicateLines(["b", "a", "b", "", ""])).toEqual(["b", "a", ""]);
    });

    it("trims spaces and tabs at line ends only", () => {
        expect(trimTrailingWhitespace(["  keep  ", "x\t", ""])).toEqual(["  keep", "x", ""]);
    });

    it("joins lines with single spaces", () => {
        expect(joinLines(["one  ", "    two", "", "three"])).toEqual(["one two three"]);
        expect(joinLines([])).toEqual([""]);
    });

    it("title cases words, keeping apostrophes inside them", () => {
        expect(toTitleCase("it's a NEW day-trip")).toBe("It's A New Day-Trip");
    });
});

describe("formatJson", () => {
    it("lays out JSON with the given indentation and keeps CRLF files CRLF", () => {
        expect(formatJson('{"a":[1,2]}', "  ")).toBe('{\n  "a": [\n    1,\n    2\n  ]\n}\n');
        expect(formatJson('{"a":1}\r\n', "\t")).toBe('{\r\n\t"a": 1\r\n}\r\n');
    });

    it("refuses text that is not plain JSON", () => {
        expect(formatJson("{ // note\n}", "  ")).toBeNull();
        expect(formatJson("", "  ")).toBeNull();
    });
});

describe("editor commands", () => {
    it("sorts the whole file when nothing is selected", () => {
        const view = viewOf("c\na\nb");
        expect(rewriteLines(view, (lines) => sortLines(lines))).toBe(true);
        expect(view.state.doc.toString()).toBe("a\nb\nc");
        expect(rewriteLines(view, (lines) => sortLines(lines))).toBe(false);
    });

    it("sorts only the selected lines, not a line the selection merely touches at its start", () => {
        const view = viewOf("z\nc\nb\na", EditorSelection.single(2, 6));
        rewriteLines(view, (lines) => sortLines(lines));
        expect(view.state.doc.toString()).toBe("z\nb\nc\na");
    });

    it("joins the cursor's line with the next one", () => {
        const view = viewOf("first\n   second\nthird", EditorSelection.single(1));
        expect(joinSelectedLines(view)).toBe(true);
        expect(view.state.doc.toString()).toBe("first second\nthird");
    });

    it("does nothing when joining on the last line", () => {
        const view = viewOf("only", EditorSelection.single(2));
        expect(joinSelectedLines(view)).toBe(false);
    });

    it("upper cases the word at each cursor", () => {
        const view = viewOf("one two", EditorSelection.create([EditorSelection.cursor(1), EditorSelection.cursor(5)]));
        rewriteSelections(view, (text) => text.toUpperCase());
        expect(view.state.doc.toString()).toBe("ONE TWO");
    });

    it("formats a JSON file with the editor's indentation", () => {
        const view = viewOf('{"a":1}');
        expect(formatJsonDocument(view)).toBe(true);
        expect(view.state.doc.toString()).toBe('{\n  "a": 1\n}\n');
        expect(formatJsonDocument(viewOf("{oops"))).toBe(false);
    });
});
