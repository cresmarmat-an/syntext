import { describe, expect, it } from "vitest";
import { copyName, isSameOrInside, outermostPaths, rebasePath } from "./paths";

describe("isSameOrInside", () => {
    it("matches the folder itself and anything below it", () => {
        expect(isSameOrInside("/w/src", "/w/src")).toBe(true);
        expect(isSameOrInside("/w/src", "/w/src/a/b.ts")).toBe(true);
        expect(isSameOrInside("C:\\w\\src", "C:\\w\\src\\main.rs")).toBe(true);
    });

    it("does not match siblings that share a prefix", () => {
        expect(isSameOrInside("/w/src", "/w/src2/a.ts")).toBe(false);
        expect(isSameOrInside("/w/src", "/w")).toBe(false);
    });
});

describe("rebasePath", () => {
    it("moves the entry and everything inside it", () => {
        expect(rebasePath("/w/old", "/w/old", "/w/new")).toBe("/w/new");
        expect(rebasePath("/w/old/a/b.ts", "/w/old", "/w/lib/new")).toBe("/w/lib/new/a/b.ts");
    });

    it("leaves other paths alone", () => {
        expect(rebasePath("/w/older/a.ts", "/w/old", "/w/new")).toBe("/w/older/a.ts");
    });
});

describe("copyName", () => {
    it("keeps a free name and numbers later copies before the extension", () => {
        expect(copyName("a.ts", new Set())).toBe("a.ts");
        expect(copyName("a.ts", new Set(["a.ts"]))).toBe("a copy.ts");
        expect(copyName("a.ts", new Set(["a.ts", "a copy.ts"]))).toBe("a copy 2.ts");
    });

    it("treats dotfiles and folders as names without an extension", () => {
        expect(copyName(".env", new Set([".env"]))).toBe(".env copy");
        expect(copyName("src", new Set(["src"]))).toBe("src copy");
    });
});

describe("outermostPaths", () => {
    it("drops entries already covered by a selected folder", () => {
        expect(outermostPaths(["/w/src", "/w/src/a.ts", "/w/b.ts"])).toEqual(["/w/src", "/w/b.ts"]);
        expect(outermostPaths([])).toEqual([]);
    });
});
