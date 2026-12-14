/*
    Release versions as tagged on GitHub ("v1.2.3") and as the app reports them ("1.2.3").
    Pre-release suffixes ("-beta.1") sort before the plain version, as in semantic versioning.
*/

export interface Version {
    major: number;
    minor: number;
    patch: number;
    preRelease: string | null;
}

const VERSION_PATTERN = /^v?(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?:-([0-9A-Za-z.-]{1,64}))?(?:\+[0-9A-Za-z.-]{1,64})?$/;

export function parseVersion(text: string): Version | null {
    const match = VERSION_PATTERN.exec(text.trim());
    if (match === null) {
        return null;
    }
    const [, major, minor, patch, preRelease] = match;
    return { major: Number(major), minor: Number(minor), patch: Number(patch), preRelease: preRelease ?? null };
}

// Negative when `left` is older, positive when newer, zero when equal.
export function compareVersions(left: Version, right: Version): number {
    const core = left.major - right.major || left.minor - right.minor || left.patch - right.patch;
    if (core !== 0) {
        return core;
    }
    if (left.preRelease === right.preRelease) {
        return 0;
    }
    if (left.preRelease === null) {
        return 1;
    }
    if (right.preRelease === null) {
        return -1;
    }
    return comparePreRelease(left.preRelease, right.preRelease);
}

// True when `candidate` is a newer release than `current`. Unreadable versions are never newer.
export function isNewerVersion(candidate: string, current: string): boolean {
    const next = parseVersion(candidate);
    const installed = parseVersion(current);
    return next !== null && installed !== null && compareVersions(next, installed) > 0;
}

function comparePreRelease(left: string, right: string): number {
    const leftParts = left.split(".");
    const rightParts = right.split(".");
    for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index++) {
        const leftPart = leftParts[index];
        const rightPart = rightParts[index];
        if (leftPart === undefined || rightPart === undefined) {
            return leftPart === undefined ? -1 : 1;
        }
        const leftNumber = /^\d+$/.test(leftPart) ? Number(leftPart) : null;
        const rightNumber = /^\d+$/.test(rightPart) ? Number(rightPart) : null;
        if (leftNumber !== null && rightNumber !== null) {
            if (leftNumber !== rightNumber) {
                return leftNumber - rightNumber;
            }
            continue;
        }
        // Numeric identifiers sort before text ones.
        if (leftNumber !== null || rightNumber !== null) {
            return leftNumber !== null ? -1 : 1;
        }
        if (leftPart !== rightPart) {
            return leftPart < rightPart ? -1 : 1;
        }
    }
    return 0;
}
