import { describe, expect, it } from "vitest";
import { TreeSelection } from "./tree-selection";

const VISIBLE = ["/w/a", "/w/b", "/w/c", "/w/d"];

describe("TreeSelection", () => {
    it("selects one row on a plain click", () => {
        const selection = new TreeSelection();
        selection.selectOnly("/w/a");
        selection.selectOnly("/w/c");
        expect(selection.paths).toEqual(["/w/c"]);
        expect(selection.anchor).toBe("/w/c");
    });

    it("toggles rows on a modifier click", () => {
        const selection = new TreeSelection();
        selection.selectOnly("/w/a");
        selection.toggle("/w/c");
        expect(selection.paths.sort()).toEqual(["/w/a", "/w/c"]);
        selection.toggle("/w/a");
        expect(selection.paths).toEqual(["/w/c"]);
    });

    it("extends from the anchor in either direction", () => {
        const selection = new TreeSelection();
        selection.selectOnly("/w/b");
        selection.extendTo("/w/d", VISIBLE);
        expect(selection.paths).toEqual(["/w/b", "/w/c", "/w/d"]);
        selection.extendTo("/w/a", VISIBLE);
        expect(selection.paths).toEqual(["/w/a", "/w/b"]);
    });

    it("falls back to a single row when there is no visible anchor", () => {
        const selection = new TreeSelection();
        selection.extendTo("/w/c", VISIBLE);
        expect(selection.paths).toEqual(["/w/c"]);
        selection.selectOnly("/w/hidden");
        selection.extendTo("/w/a", VISIBLE);
        expect(selection.paths).toEqual(["/w/a"]);
    });

    it("drops and remaps paths after file operations", () => {
        const selection = new TreeSelection();
        selection.selectAll(VISIBLE);
        selection.retain((path) => path !== "/w/b");
        expect(selection.size).toBe(3);
        selection.remap((path) => path.replace("/w/", "/x/"));
        expect(selection.has("/x/a")).toBe(true);
        expect(selection.has("/w/a")).toBe(false);
        selection.clear();
        expect(selection.size).toBe(0);
        expect(selection.anchor).toBeNull();
    });
});
