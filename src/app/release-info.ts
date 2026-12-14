import { parseVersion } from "../core/versions";

// Syntext looks for a new release at most this often on its own.
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface ReleaseApk {
    url: string;
    name: string;
    // A debug-signed APK cannot update an app signed with another key; Android refuses it.
    debugSigned: boolean;
}

export interface ReleaseInfo {
    tag: string;
    pageUrl: string;
    apk: ReleaseApk | null;
}

export function latestReleaseUrl(repository: string): string {
    return `https://api.github.com/repos/${repository}/releases/latest`;
}

export function isUpdateCheckDue(lastCheck: number, now: number): boolean {
    // A clock set back would otherwise stop checks until it caught up.
    return lastCheck > now || now - lastCheck >= UPDATE_CHECK_INTERVAL_MS;
}

/*
    Reads GitHub's answer for the latest release. Links are kept only when they point into this
    repository's own releases, the same rule the Rust side checks again before using them.
*/
export function readRelease(raw: unknown, repository: string): ReleaseInfo | null {
    if (!isRecord(raw)) {
        return null;
    }
    const tag = raw["tag_name"];
    const pageUrl = raw["html_url"];
    if (typeof tag !== "string" || parseVersion(tag) === null || typeof pageUrl !== "string" || !pageUrl.startsWith(`https://github.com/${repository}/releases/`)) {
        return null;
    }
    return { tag, pageUrl, apk: findApk(raw["assets"], repository) };
}

function findApk(assets: unknown, repository: string): ReleaseApk | null {
    if (!Array.isArray(assets)) {
        return null;
    }
    const downloadPrefix = `https://github.com/${repository}/releases/download/`;
    const apks: ReleaseApk[] = [];
    for (const asset of assets) {
        if (!isRecord(asset)) {
            continue;
        }
        const name = asset["name"];
        const url = asset["browser_download_url"];
        // Test-signed builds come only from manual workflow runs and are never offered.
        if (typeof name === "string" && typeof url === "string" && name.endsWith(".apk") && !name.includes("test-signed") && url.startsWith(downloadPrefix)) {
            apks.push({ url, name, debugSigned: name.includes("android-debug") });
        }
    }
    // A release-signed APK can update the installed app in place, so it is preferred.
    return apks.find((apk) => !apk.debugSigned) ?? apks[0] ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
