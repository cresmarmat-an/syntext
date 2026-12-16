import { describe, expect, it } from "vitest";
import { previewKindFor } from "./preview-kinds";

describe("previewKindFor", () => {
    it("follows the language mode for Markdown, HTML and JSON", () => {
        expect(previewKindFor("/notes/readme.md", "markdown")).toBe("markdown");
        expect(previewKindFor("/notes/todo.txt", "markdown")).toBe("markdown");
        expect(previewKindFor("/site/index.html", "html")).toBe("html");
        expect(previewKindFor("/app/tsconfig.json", "jsonc")).toBe("json");
    });

    it("uses the extension for SVG and table files whatever the language mode", () => {
        expect(previewKindFor("/art/logo.svg", "xml")).toBe("svg");
        expect(previewKindFor("/data/sales.CSV", "plaintext")).toBe("csv");
        expect(previewKindFor("/data/sales.tsv", "plaintext")).toBe("tsv");
    });

    it("falls back to the extension when the language mode is plain text", () => {
        expect(previewKindFor("/notes/readme.markdown", "plaintext")).toBe("markdown");
    });

    it("has no preview for other files, dotfiles or names without an extension", () => {
        expect(previewKindFor("/src/main.ts", "typescript")).toBeNull();
        expect(previewKindFor("/config/.md", "plaintext")).toBeNull();
        expect(previewKindFor("/Makefile", "plaintext")).toBeNull();
        expect(previewKindFor("", "plaintext")).toBeNull();
    });
});
