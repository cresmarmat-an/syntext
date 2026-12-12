import { isTauri } from "@tauri-apps/api/core";

export type OperatingSystem = "android" | "windows" | "linux" | "macos" | "other";

export interface PlatformInfo {
    // True inside the Tauri shell, false when the UI runs in a plain browser (vite dev).
    native: boolean;
    os: OperatingSystem;
    // Phones and tablets: no frameless window, no terminal, touch-first layout.
    mobile: boolean;
}

export function detectPlatform(): PlatformInfo {
    const os = detectOperatingSystem(navigator.userAgent);
    return { native: isTauri(), os, mobile: os === "android" };
}

function detectOperatingSystem(userAgent: string): OperatingSystem {
    if (/Android/i.test(userAgent)) {
        return "android";
    }
    if (/Windows/i.test(userAgent)) {
        return "windows";
    }
    if (/Mac OS X|Macintosh/i.test(userAgent)) {
        return "macos";
    }
    if (/Linux|X11/i.test(userAgent)) {
        return "linux";
    }
    return "other";
}
