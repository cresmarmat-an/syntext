import { describe, expect, it } from "vitest";
import { UPDATE_CHECK_INTERVAL_MS, isUpdateCheckDue, readRelease } from "./release-info";

const REPOSITORY = "owner/syntext";
const download = (name: string) => `https://github.com/${REPOSITORY}/releases/download/v0.2.0/${name}`;

function release(assets: unknown[]): unknown {
    return { tag_name: "v0.2.0", html_url: `https://github.com/${REPOSITORY}/releases/tag/v0.2.0`, assets };
}

describe("readRelease", () => {
    it("reads the tag, the page and the APK", () => {
        const info = readRelease(release([{ name: "Syntext_v0.2.0_android.apk", browser_download_url: download("Syntext_v0.2.0_android.apk") }]), REPOSITORY);
        expect(info).toEqual({
            tag: "v0.2.0",
            pageUrl: `https://github.com/${REPOSITORY}/releases/tag/v0.2.0`,
            apk: { url: download("Syntext_v0.2.0_android.apk"), name: "Syntext_v0.2.0_android.apk", debugSigned: false },
        });
    });

    it("prefers a release-signed APK and marks debug-signed ones", () => {
        const debugOnly = readRelease(release([{ name: "Syntext_v0.2.0_android-debug.apk", browser_download_url: download("Syntext_v0.2.0_android-debug.apk") }]), REPOSITORY);
        expect(debugOnly?.apk?.debugSigned).toBe(true);
        const both = readRelease(
            release([
                { name: "Syntext_v0.2.0_android-debug.apk", browser_download_url: download("Syntext_v0.2.0_android-debug.apk") },
                { name: "Syntext_v0.2.0_android.apk", browser_download_url: download("Syntext_v0.2.0_android.apk") },
            ]),
            REPOSITORY,
        );
        expect(both?.apk?.name).toBe("Syntext_v0.2.0_android.apk");
    });

    it("ignores files from elsewhere and test-signed builds", () => {
        const info = readRelease(
            release([
                { name: "Syntext.apk", browser_download_url: "https://example.com/Syntext.apk" },
                { name: "Syntext_v0.2.0_android-test-signed.apk", browser_download_url: download("Syntext_v0.2.0_android-test-signed.apk") },
                { name: "Syntext_0.2.0_x64-setup.exe", browser_download_url: download("Syntext_0.2.0_x64-setup.exe") },
                "not an asset",
            ]),
            REPOSITORY,
        );
        expect(info?.apk).toBeNull();
    });

    it("refuses answers that are not a release of this repository", () => {
        expect(readRelease(null, REPOSITORY)).toBeNull();
        expect(readRelease({ message: "Not Found" }, REPOSITORY)).toBeNull();
        expect(readRelease({ tag_name: "nightly", html_url: `https://github.com/${REPOSITORY}/releases/tag/nightly` }, REPOSITORY)).toBeNull();
        expect(readRelease({ tag_name: "v1.0.0", html_url: "https://github.com/other/syntext/releases/tag/v1.0.0" }, REPOSITORY)).toBeNull();
    });
});

describe("isUpdateCheckDue", () => {
    it("checks once a day", () => {
        const now = 10 * UPDATE_CHECK_INTERVAL_MS;
        expect(isUpdateCheckDue(0, now)).toBe(true);
        expect(isUpdateCheckDue(now - UPDATE_CHECK_INTERVAL_MS + 1, now)).toBe(false);
        expect(isUpdateCheckDue(now - UPDATE_CHECK_INTERVAL_MS, now)).toBe(true);
    });

    it("checks again when the clock went back", () => {
        expect(isUpdateCheckDue(5_000, 1_000)).toBe(true);
    });
});
