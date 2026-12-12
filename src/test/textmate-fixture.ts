import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { ExtensionService } from "../extensions/extension-service";
import type { ExtensionBackend } from "../platform/backend";
import { TextMateEngine } from "../editor/textmate/engine";

/*
    Builds the real extension service and TextMate engine for tests, using the built-in
    extensions and the Oniguruma WebAssembly file from node_modules.
*/

const require = createRequire(import.meta.url);

const noInstalledExtensions: ExtensionBackend = {
    canInstallFolder: false,
    list: async () => [],
    readFile: () => Promise.reject(new Error("No installed extensions in tests.")),
    installZip: () => Promise.reject(new Error("Not available in tests.")),
    installFolder: () => Promise.reject(new Error("Not available in tests.")),
    pickFolder: async () => null,
    uninstall: () => Promise.reject(new Error("Not available in tests.")),
};

export function createTestExtensionService(): ExtensionService {
    return new ExtensionService(noInstalledExtensions, [], () => undefined);
}

export function createTestEngine(service: ExtensionService): TextMateEngine {
    const wasmPath = require.resolve("vscode-oniguruma/release/onig.wasm");
    return TextMateEngine.create(
        async () => {
            const bytes = await readFile(wasmPath);
            return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
        { loadRawGrammar: (scope) => service.loadRawGrammar(scope), injectionsFor: (scope) => service.languages.injectionsFor(scope) },
    );
}
