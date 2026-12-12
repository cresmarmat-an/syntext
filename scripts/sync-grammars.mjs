/*
    Copies the TextMate grammars that the built-in extensions use from the tm-grammars
    package into each extension's syntaxes/ folder. The copies are build output and are
    not committed; extensions/vendored-grammars.json lists what goes where.
*/
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const extensionsRoot = join(projectRoot, "extensions");
const require = createRequire(import.meta.url);

async function main() {
    const listing = JSON.parse(await readFile(join(extensionsRoot, "vendored-grammars.json"), "utf8"));
    const grammarsRoot = dirname(require.resolve("tm-grammars/grammars/json.json"));
    const entries = Object.entries(listing.files);
    for (const [destination, grammarName] of entries) {
        const target = join(extensionsRoot, destination);
        if (!target.startsWith(extensionsRoot)) {
            throw new Error(`Refusing to write outside extensions/: ${destination}`);
        }
        await mkdir(dirname(target), { recursive: true });
        await copyFile(join(grammarsRoot, `${grammarName}.json`), target);
    }
    console.log(`Synced ${entries.length} grammars into extensions/.`);
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
