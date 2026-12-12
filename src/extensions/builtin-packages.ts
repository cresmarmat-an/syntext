import { MANIFEST_FILE_NAME, parseManifest } from "./contributions";
import type { ExtensionPackage } from "./package";

/*
    Built-in extensions live in /extensions at the repository root, in the same format users
    write. Manifests are bundled eagerly; grammar, theme and configuration files load on demand.
*/

const BUILTIN_ROOT = "/extensions/";

const manifestModules = import.meta.glob<unknown>("/extensions/*/extension.json", { eager: true, import: "default" });
const fileModules = import.meta.glob<string>(["/extensions/*/**/*", "!/extensions/*/extension.json", "!/extensions/vendored-grammars.json"], {
    query: "?raw",
    import: "default",
});

export function loadBuiltinPackages(): ExtensionPackage[] {
    return Object.entries(manifestModules)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([manifestPath, raw]) => {
            const folder = manifestPath.slice(0, manifestPath.length - MANIFEST_FILE_NAME.length);
            return {
                manifest: parseManifest(raw),
                builtin: true,
                readFile: (relativePath: string) => readBuiltinFile(folder, relativePath),
            };
        });
}

async function readBuiltinFile(folder: string, relativePath: string): Promise<string> {
    const loader = fileModules[`${folder}${relativePath}`];
    if (loader === undefined) {
        throw new Error(`Built-in file not found: ${folder.slice(BUILTIN_ROOT.length)}${relativePath}`);
    }
    return loader();
}
