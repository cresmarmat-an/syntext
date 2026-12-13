import { describe, expect, it } from "vitest";
import { MAX_REMEMBERED_FILES, openFilesRecord, parseOpenFiles, rememberOpenFiles } from "./open-files";

describe("openFilesRecord", () => {
    it("keeps tab order and drops duplicates", () => {
        expect(openFilesRecord(["/w/a", "/w/b", "/w/a"], "/w/b")).toEqual({ paths: ["/w/a", "/w/b"], active: "/w/b" });
    });

    it("forgets an active path that is not among the open files", () => {
        expect(openFilesRecord(["/w/a"], "/w/z").active).toBeNull();
    });

    it("keeps an empty record for a folder with nothing open", () => {
        expect(openFilesRecord([], null)).toEqual({ paths: [], active: null });
    });

    it("caps the number of files", () => {
        const paths = Array.from({ length: MAX_REMEMBERED_FILES + 5 }, (_, index) => `/w/${index}`);
        const last = paths[paths.length - 1] ?? null;
        const record = openFilesRecord(paths, last);
        expect(record.paths).toHaveLength(MAX_REMEMBERED_FILES);
        expect(record.active).toBeNull();
    });
});

describe("rememberOpenFiles", () => {
    const record = openFilesRecord(["/a/x"], "/a/x");

    it("stores the folder's record", () => {
        expect(rememberOpenFiles({}, "/a", record, ["/a"])).toEqual({ "/a": record });
    });

    it("replaces an older record for the same folder", () => {
        const older = openFilesRecord(["/a/old"], null);
        expect(rememberOpenFiles({ "/a": older }, "/a", record, ["/a"])["/a"]).toBe(record);
    });

    it("drops folders that left the recent list and keeps the others", () => {
        const other = openFilesRecord(["/b/y"], null);
        const gone = openFilesRecord(["/c/z"], null);
        expect(rememberOpenFiles({ "/b": other, "/c": gone }, "/a", record, ["/a", "/b"])).toEqual({ "/a": record, "/b": other });
    });

    it("stores nothing for a folder that is not in the recent list", () => {
        expect(rememberOpenFiles({}, "/a", record, [])).toEqual({});
    });
});

describe("parseOpenFiles", () => {
    it("reads a valid setting", () => {
        expect(parseOpenFiles({ "/a": { paths: ["/a/x"], active: "/a/x" } })).toEqual({ "/a": { paths: ["/a/x"], active: "/a/x" } });
    });

    it("ignores malformed values", () => {
        expect(parseOpenFiles(null)).toEqual({});
        expect(parseOpenFiles([])).toEqual({});
        expect(parseOpenFiles("x")).toEqual({});
        expect(parseOpenFiles({ "/a": "x", "/b": { paths: "x" }, "/c": null })).toEqual({});
    });

    it("drops entries in a path list that are not strings", () => {
        expect(parseOpenFiles({ "/a": { paths: ["/a/x", 3, null], active: 7 } })).toEqual({ "/a": { paths: ["/a/x"], active: null } });
    });
});
