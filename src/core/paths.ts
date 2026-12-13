/*
    Path helpers that work on both POSIX and Windows paths as returned by the backend.
    Paths are treated as opaque strings: the separator found in the path is preserved.
*/

const SEPARATOR_PATTERN = /[\\/]/;

function separatorOf(path: string): "/" | "\\" {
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

// True when `path` is `ancestor` itself or lies anywhere inside it.
export function isSameOrInside(ancestor: string, path: string): boolean {
    const base = trimTrailingSeparators(ancestor);
    if (path === base) {
        return true;
    }
    return path.startsWith(base) && SEPARATOR_PATTERN.test(path.charAt(base.length));
}

// Rewrites a path after the folder or file at `from` moved to `to`. Unrelated paths come back unchanged.
export function rebasePath(path: string, from: string, to: string): string {
    if (!isSameOrInside(from, path)) {
        return path;
    }
    return `${trimTrailingSeparators(to)}${path.slice(trimTrailingSeparators(from).length)}`;
}

/*
    A free name for a pasted copy, in the style file managers use: "notes copy.md", then
    "notes copy 2.md". The extension stays last so the copy keeps its file type.
*/
export function copyName(name: string, taken: ReadonlySet<string>): string {
    if (!taken.has(name)) {
        return name;
    }
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : "";
    for (let attempt = 1; ; attempt++) {
        const candidate = `${stem} copy${attempt === 1 ? "" : ` ${attempt}`}${extension}`;
        if (!taken.has(candidate)) {
            return candidate;
        }
    }
}

// Drops paths that sit inside another listed path, so a folder and its contents act once.
export function outermostPaths(paths: readonly string[]): string[] {
    return paths.filter((path) => !paths.some((other) => other !== path && isSameOrInside(other, path)));
}

function trimTrailingSeparators(path: string): string {
    let end = path.length;
    while (end > 1 && (path[end - 1] === "/" || path[end - 1] === "\\")) {
        end -= 1;
    }
    return path.slice(0, end);
}
