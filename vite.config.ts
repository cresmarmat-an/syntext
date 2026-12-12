import { defineConfig } from "vitest/config";

/*
    Tauri expects a fixed dev server port and serves the built files from dist/.
    TAURI_DEV_HOST is set by the Tauri CLI when developing against a phone, so the
    device on the local network can reach the dev server.
*/
const DEV_SERVER_PORT = 1420;
const HMR_PORT = 1421;
const devHost = process.env["TAURI_DEV_HOST"];

export default defineConfig({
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
