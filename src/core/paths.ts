/*
    Path helpers that work on both POSIX and Windows paths as returned by the backend.
    Paths are treated as opaque strings: the separator found in the path is preserved.
*/

const SEPARATOR_PATTERN = /[\\/]/;

export function separatorOf(path: string): "/" | "\\" {
    return path.includes("\\") && !path.includes("/") ? "\\" : "/";
}

export function basename(path: string): string {
    const trimmed = trimTrailingSeparators(path);
    const parts = trimmed.split(SEPARATOR_PATTERN);
    return parts[parts.length - 1] ?? trimmed;
}

export function dirname(path: string): string {
    const trimmed = trimTrailingSeparators(path);
    const index = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
    if (index < 0) {
        return "";
    }
    if (index === 0) {
        return trimmed.slice(0, 1);
    }
    return trimmed.slice(0, index);
}

export function extname(path: string): string {
    const name = basename(path);
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(dot) : "";
}

export function joinPath(base: string, name: string): string {
    if (base.length === 0) {
        return name;
    }
    const separator = separatorOf(base);
    return base.endsWith("/") || base.endsWith("\\") ? `${base}${name}` : `${base}${separator}${name}`;
}

// Returns the path of `target` relative to `root`, or the original path when outside root.
export function relativePath(root: string, target: string): string {
    const normalizedRoot = trimTrailingSeparators(root);
    if (normalizedRoot.length === 0 || !target.startsWith(normalizedRoot)) {
        return target;
    }
    const rest = target.slice(normalizedRoot.length);
    if (rest.length === 0) {
        return "";
    }
    if (!SEPARATOR_PATTERN.test(rest.charAt(0))) {
        return target;
    }
    return rest.slice(1);
}

export function isInside(root: string, target: string): boolean {
    return relativePath(root, target) !== target || trimTrailingSeparators(root) === trimTrailingSeparators(target);
}

export function pathSegments(path: string): string[] {
    return path.split(SEPARATOR_PATTERN).filter((segment) => segment.length > 0);
}

// Rejects names that would escape their folder or that the file systems we target refuse.
export function validateEntryName(name: string): string | null {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
        return "Name cannot be empty.";
    }
    if (trimmed === "." || trimmed === "..") {
        return "Name cannot be '.' or '..'.";
    }
    if (/[\\/:*?"<>|\u0000]/.test(trimmed)) {
        return "Name cannot contain \\ / : * ? \" < > |";
    }
    return null;
}

function trimTrailingSeparators(path: string): string {
    let end = path.length;
    while (end > 1 && (path[end - 1] === "/" || path[end - 1] === "\\")) {
        end -= 1;
    }
    return path.slice(0, end);
}
