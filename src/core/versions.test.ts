import { describe, expect, it } from "vitest";
import { compareVersions, isNewerVersion, parseVersion, type Version } from "./versions";

function version(text: string): Version {
    const parsed = parseVersion(text);
    if (parsed === null) {
        throw new Error(`${text} is not a version.`);
    }
    return parsed;
}

describe("versions", () => {
    it("reads tags and plain versions", () => {
        expect(parseVersion("v0.2.0")).toEqual({ major: 0, minor: 2, patch: 0, preRelease: null });
        expect(parseVersion(" 1.10.3-beta.2+build.5 ")).toEqual({ major: 1, minor: 10, patch: 3, preRelease: "beta.2" });
        expect(parseVersion("1.2")).toBeNull();
        expect(parseVersion("latest")).toBeNull();
        expect(parseVersion("")).toBeNull();
    });

    it("compares numerically, not as text", () => {
        expect(isNewerVersion("v0.10.0", "0.9.9")).toBe(true);
        expect(isNewerVersion("v0.1.1", "0.1.1")).toBe(false);
        expect(isNewerVersion("v0.1.0", "0.1.1")).toBe(false);
        expect(isNewerVersion("v2.0.0", "1.99.99")).toBe(true);
    });

    it("puts pre-releases before their release", () => {
        expect(compareVersions(version("1.0.0-beta"), version("1.0.0"))).toBeLessThan(0);
        expect(compareVersions(version("1.0.0-beta.2"), version("1.0.0-beta.10"))).toBeLessThan(0);
        expect(compareVersions(version("1.0.0-1"), version("1.0.0-alpha"))).toBeLessThan(0);
        expect(compareVersions(version("1.0.0-alpha"), version("1.0.0-alpha.1"))).toBeLessThan(0);
        expect(isNewerVersion("1.0.0", "1.0.0-rc.1")).toBe(true);
    });

    it("never treats an unreadable version as newer", () => {
        expect(isNewerVersion("nightly", "0.1.0")).toBe(false);
        expect(isNewerVersion("v0.2.0", "dev")).toBe(false);
    });
});
