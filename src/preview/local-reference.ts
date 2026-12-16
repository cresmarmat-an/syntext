import { dirname } from "../core/paths";

const SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const WINDOWS_DRIVE_PATTERN = /^[a-zA-Z]:[\\/]/;

/*
    Turns an address written in a page (an image, a stylesheet or a link) into the path of a
    file on disk, read relative to the page's own folder. A leading slash means the open
    folder, as it does for pages on a code host. Web addresses, data: URIs and in-page anchors
    are not local files, so they give null, and so does a root-relative address with no
    folder open.
*/
export function resolveLocalReference(documentPath: string, reference: string, workspaceRoot: string | null): string | null {
    const trimmed = reference.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#") || trimmed.startsWith("//")) {
        return null;
    }
    if (SCHEME_PATTERN.test(trimmed) && !WINDOWS_DRIVE_PATTERN.test(trimmed)) {
        return null;
    }
    const withoutSuffix = trimmed.split(/[?#]/, 1)[0] ?? "";
    const decoded = safeDecode(withoutSuffix);
    if (decoded.length === 0) {
        return null;
    }
    if (WINDOWS_DRIVE_PATTERN.test(decoded)) {
        return normalize(decoded, []);
    }
    if (decoded.startsWith("/") || decoded.startsWith("\\")) {
        return workspaceRoot === null ? null : normalize(workspaceRoot, splitSegments(decoded));
    }
    return normalize(dirname(documentPath), splitSegments(decoded));
}

function safeDecode(text: string): string {
    try {
        return decodeURIComponent(text);
    } catch {
        // A stray % that is not an escape is part of the file name.
        return text;
    }
}

function splitSegments(path: string): string[] {
    return path.split(/[\\/]/).filter((segment) => segment.length > 0);
}

// Applies `segments` to `base`, resolving "." and "..", and never climbing above the root.
function normalize(base: string, segments: readonly string[]): string {
    const separator = base.includes("\\") && !base.includes("/") ? "\\" : "/";
    const [root = "", ...rest] = base.split(/[\\/]/);
    const stack: string[] = [];
    for (const segment of [...rest, ...segments]) {
        if (segment.length === 0 || segment === ".") {
            continue;
        }
        if (segment === "..") {
            stack.pop();
        } else {
            stack.push(segment);
        }
    }
    return [root, ...stack].join(separator);
}
