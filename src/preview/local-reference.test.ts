import { describe, expect, it } from "vitest";
import { resolveLocalReference } from "./local-reference";

describe("resolveLocalReference", () => {
    it("reads addresses relative to the page's folder", () => {
        expect(resolveLocalReference("/site/docs/index.html", "img/logo.png", null)).toBe("/site/docs/img/logo.png");
        expect(resolveLocalReference("/site/docs/index.html", "./a/../b.css?v=2#x", null)).toBe("/site/docs/b.css");
        expect(resolveLocalReference("/site/docs/index.html", "../shared/My%20Logo.png", null)).toBe("/site/shared/My Logo.png");
    });

    it("never climbs above the root", () => {
        expect(resolveLocalReference("/a/page.md", "../../../x.png", null)).toBe("/x.png");
    });

    it("keeps Windows paths and separators", () => {
        expect(resolveLocalReference("C:\\site\\index.html", "img\\logo.png", null)).toBe("C:\\site\\img\\logo.png");
        expect(resolveLocalReference("C:\\site\\index.html", "D:/art/a.png", null)).toBe("D:/art/a.png");
    });

    it("reads a leading slash from the open folder", () => {
        expect(resolveLocalReference("/repo/docs/guide.md", "/assets/a.png", "/repo")).toBe("/repo/assets/a.png");
        expect(resolveLocalReference("/repo/docs/guide.md", "/assets/a.png", null)).toBeNull();
    });

    it("gives null for web addresses, data, anchors and empty text", () => {
        for (const reference of ["https://example.com/a.png", "//cdn.example.com/a.js", "data:image/png;base64,AA", "mailto:a@b.c", "#top", "  ", "?x=1"]) {
            expect(resolveLocalReference("/site/index.html", reference, "/site")).toBeNull();
        }
    });

    it("keeps a stray percent sign as part of the name", () => {
        expect(resolveLocalReference("/site/index.html", "100%.png", null)).toBe("/site/100%.png");
    });
});
