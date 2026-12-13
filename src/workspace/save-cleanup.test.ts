import { ChangeSet, Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { saveCleanupChanges, type SaveCleanupOptions } from "./save-cleanup";

function cleaned(text: string, options: SaveCleanupOptions): string {
    const doc = Text.of(text.split("\n"));
    return ChangeSet.of(saveCleanupChanges(doc, options), doc.length).apply(doc).toString();
}

const trimOnly = { trimTrailingWhitespace: true, insertFinalNewline: false };
const newlineOnly = { trimTrailingWhitespace: false, insertFinalNewline: true };
const both = { trimTrailingWhitespace: true, insertFinalNewline: true };

describe("save cleanup", () => {
    it("changes nothing when both options are off", () => {
        const doc = Text.of(["a  ", "b"]);
        expect(saveCleanupChanges(doc, { trimTrailingWhitespace: false, insertFinalNewline: false })).toEqual([]);
    });

    it("trims spaces and tabs at line ends only", () => {
        expect(cleaned("  keep indent  \n\tx\t \nclean", trimOnly)).toBe("  keep indent\n\tx\nclean");
    });

    it("empties lines made only of whitespace", () => {
        expect(cleaned("a\n   \nb", trimOnly)).toBe("a\n\nb");
    });

    it("adds a final newline only when missing", () => {
        expect(cleaned("a\nb", newlineOnly)).toBe("a\nb\n");
        expect(cleaned("a\nb\n", newlineOnly)).toBe("a\nb\n");
    });

    it("leaves an empty file empty", () => {
        expect(cleaned("", newlineOnly)).toBe("");
        expect(cleaned("   ", both)).toBe("");
    });

    it("counts a last line that trims to nothing as ending in a newline", () => {
        expect(cleaned("a\n  ", both)).toBe("a\n");
    });

    it("trims and adds the newline together", () => {
        expect(cleaned("a \nb ", both)).toBe("a\nb\n");
    });
});
