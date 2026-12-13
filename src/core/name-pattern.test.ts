import { describe, expect, it } from "vitest";
import { compileNameMatcher, isHiddenPath } from "./name-pattern";

describe("name patterns", () => {
    it("matches exact names, ignoring case", () => {
        const matches = compileNameMatcher([".git", "Thumbs.db"]);
        expect(matches(".git")).toBe(true);
        expect(matches("THUMBS.DB")).toBe(true);
        expect(matches(".github")).toBe(false);
        expect(matches("x.git")).toBe(false);
    });

    it("supports * and ? wildcards", () => {
        const matches = compileNameMatcher(["*.log", "file?.txt"]);
        expect(matches("build.log")).toBe(true);
        expect(matches(".log")).toBe(true);
        expect(matches("build.log.old")).toBe(false);
        expect(matches("file1.txt")).toBe(true);
        expect(matches("file12.txt")).toBe(false);
    });

    it("treats regular expression characters literally", () => {
        const matches = compileNameMatcher(["a+b(1).[x]"]);
        expect(matches("a+b(1).[x]")).toBe(true);
        expect(matches("aab(1).x")).toBe(false);
    });

    it("matches nothing without patterns", () => {
        expect(compileNameMatcher([])("anything")).toBe(false);
        expect(compileNameMatcher([""])("")).toBe(false);
    });

    it("hides paths inside a hidden folder", () => {
        const matches = compileNameMatcher(["node_modules", "*.log"]);
        expect(isHiddenPath("/work/app", "/work/app/node_modules/pkg/index.js", matches)).toBe(true);
        expect(isHiddenPath("/work/app", "/work/app/src/debug.log", matches)).toBe(true);
        expect(isHiddenPath("/work/app", "/work/app/src/index.ts", matches)).toBe(false);
        expect(isHiddenPath("C:\\work\\app", "C:\\work\\app\\node_modules\\a.js", matches)).toBe(true);
    });

    it("only looks at folders below the root", () => {
        const matches = compileNameMatcher(["node_modules"]);
        expect(isHiddenPath("/home/node_modules/app", "/home/node_modules/app/src/a.ts", matches)).toBe(false);
    });
});
