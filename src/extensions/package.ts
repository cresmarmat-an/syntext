import type { ExtensionManifest } from "./contributions";

// A source of extension files: a bundled built-in or a user-installed extension folder.
export interface ExtensionPackage {
    readonly manifest: ExtensionManifest;
    readonly builtin: boolean;
    readFile(relativePath: string): Promise<string>;
}

export class PackagePathError extends Error {
    override readonly name = "PackagePathError";
}

/*
    Normalizes a path declared in a manifest ("./syntaxes/x.json", "themes/../a.json")
    to a clean relative path. Paths that would leave the extension folder are rejected.
*/
export function resolvePackagePath(base: string, relative: string): string {
    const baseSegments = base.length > 0 ? base.split("/").filter((segment) => segment.length > 0) : [];
    const segments = [...baseSegments];
    for (const segment of relative.replace(/\\/g, "/").split("/")) {
        if (segment.length === 0 || segment === ".") {
            continue;
        }
        if (segment === "..") {
            if (segments.length === 0) {
                throw new PackagePathError(`Path '${relative}' leaves the extension folder.`);
            }
            segments.pop();
            continue;
        }
        segments.push(segment);
    }
    if (segments.length === 0) {
        throw new PackagePathError(`Path '${relative}' does not name a file.`);
    }
    return segments.join("/");
}

export function packageDirname(path: string): string {
    const index = path.lastIndexOf("/");
    return index < 0 ? "" : path.slice(0, index);
}
