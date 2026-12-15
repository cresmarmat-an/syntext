import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/*
    Tauri expects a fixed dev server port and serves the built files from dist/.
    TAURI_DEV_HOST is set by the Tauri CLI when developing against a phone, so the
    device on the local network can reach the dev server.
*/
const DEV_SERVER_PORT = 1420;
const HMR_PORT = 1421;
const devHost = process.env["TAURI_DEV_HOST"];

// pdf.js data files the PDF viewer fetches at run time, served from pdfjs/ beside the app.
const PDFJS_ROOT = join("node_modules", "pdfjs-dist");
const PDFJS_ASSET_FOLDERS = ["cmaps", "iccs", "standard_fonts", "wasm"];
// The script engine is only used for forms with scripts, which the viewer never runs.
const PDFJS_SKIPPED_FILE = /quickjs/i;
const PDFJS_URL_PREFIX = "/pdfjs/";

function pdfjsAssetFiles(): string[] {
    return PDFJS_ASSET_FOLDERS.flatMap((folder) =>
        readdirSync(join(PDFJS_ROOT, folder))
            .filter((name) => !PDFJS_SKIPPED_FILE.test(name) && statSync(join(PDFJS_ROOT, folder, name)).isFile())
            .map((name) => `${folder}/${name}`),
    );
}

function pdfjsAssets(): Plugin {
    let files: Set<string> | null = null;
    const assetFiles = (): Set<string> => (files ??= new Set(pdfjsAssetFiles()));
    return {
        name: "pdfjs-assets",
        configureServer(server) {
            server.middlewares.use((request, response, next) => {
                const path = request.url?.split("?")[0] ?? "";
                const relative = path.startsWith(PDFJS_URL_PREFIX) ? decodeURIComponent(path.slice(PDFJS_URL_PREFIX.length)) : null;
                // Only names from the list are served, so a request cannot reach other files.
                if (relative === null || !assetFiles().has(relative)) {
                    next();
                    return;
                }
                response.setHeader("Content-Type", relative.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
                response.end(readFileSync(join(PDFJS_ROOT, relative)));
            });
        },
        generateBundle() {
            for (const relative of assetFiles()) {
                this.emitFile({ type: "asset", fileName: `pdfjs/${relative}`, source: readFileSync(join(PDFJS_ROOT, relative)) });
            }
        },
    };
}

export default defineConfig({
    plugins: [pdfjsAssets()],
    clearScreen: false,
    server: {
        port: DEV_SERVER_PORT,
        strictPort: true,
        host: devHost ?? false,
        hmr: devHost ? { protocol: "ws", host: devHost, port: HMR_PORT } : true,
        watch: { ignored: ["**/src-tauri/**"] },
    },
    envPrefix: ["VITE_", "TAURI_ENV_"],
    build: {
        target: "es2022",
        sourcemap: false,
        chunkSizeWarningLimit: 1500,
    },
    test: {
        include: ["src/**/*.test.ts"],
        environment: "node",
    },
});
