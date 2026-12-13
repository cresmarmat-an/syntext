import { Emitter } from "../core/emitter";
import { parseOpenFiles, rememberOpenFiles, type OpenFilesByFolder, type OpenFilesRecord } from "../workspace/open-files";

export interface SettingsData {
    themeId: string;
    iconThemeId: string | null;
    recentFolders: string[];
    // The files that were open in each recent folder, reopened when the folder is opened again.
    openFiles: OpenFilesByFolder;
    wordWrap: boolean;
    fontSize: number;
    // Serialized dock layout from the desktop shell; null means the default layout.
    dockLayout: unknown;
    disabledExtensions: string[];
}

export const DEFAULT_THEME_ID = "syntext-dark";
export const MIN_FONT_SIZE = 10;
export const MAX_FONT_SIZE = 28;
const DEFAULT_FONT_SIZE = 13;
const MAX_RECENT_FOLDERS = 8;
const STORAGE_KEY = "syntext.settings.v1";

const DEFAULTS: SettingsData = {
    themeId: DEFAULT_THEME_ID,
    iconThemeId: null,
    recentFolders: [],
    openFiles: {},
    wordWrap: false,
    fontSize: DEFAULT_FONT_SIZE,
    dockLayout: null,
    disabledExtensions: [],
};

// User preferences, kept in the webview's local storage.
export class Settings {
    private data: SettingsData;
    readonly onDidChange = new Emitter<keyof SettingsData>();

    constructor(private readonly storage: Storage) {
        this.data = readSettings(storage);
    }

    get<K extends keyof SettingsData>(key: K): SettingsData[K] {
        return this.data[key];
    }

    set<K extends keyof SettingsData>(key: K, value: SettingsData[K]): void {
        this.data = { ...this.data, [key]: value };
        try {
            this.storage.setItem(STORAGE_KEY, JSON.stringify(this.data));
        } catch (error: unknown) {
            // Storage can be full or blocked; the setting still applies for this session.
            console.warn("Could not save settings:", error);
        }
        this.onDidChange.emit(key);
    }

    addRecentFolder(path: string): void {
        const recent = [path, ...this.data.recentFolders.filter((entry) => entry !== path)].slice(0, MAX_RECENT_FOLDERS);
        this.set("recentFolders", recent);
    }

    removeRecentFolder(path: string): void {
        const recent = this.data.recentFolders.filter((entry) => entry !== path);
        this.set("recentFolders", recent);
        if (Object.hasOwn(this.data.openFiles, path)) {
            // The folder has left the recent list, so its record is pruned with the rest.
            this.set("openFiles", rememberOpenFiles(this.data.openFiles, path, { paths: [], active: null }, recent));
        }
    }

    // Only folders in the recent list keep a record, so open the folder before remembering.
    rememberOpenFiles(folder: string, record: OpenFilesRecord): void {
        this.set("openFiles", rememberOpenFiles(this.data.openFiles, folder, record, this.data.recentFolders));
    }
}

function readSettings(storage: Storage): SettingsData {
    let raw: unknown = null;
    try {
        raw = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    } catch {
        // Corrupt settings are replaced by defaults rather than blocking startup.
        raw = null;
    }
    if (typeof raw !== "object" || raw === null) {
        return { ...DEFAULTS };
    }
    const stored = raw as Record<string, unknown>;
    const fontSize = typeof stored["fontSize"] === "number" ? Math.round(stored["fontSize"]) : DEFAULT_FONT_SIZE;
    return {
        themeId: typeof stored["themeId"] === "string" ? stored["themeId"] : DEFAULTS.themeId,
        iconThemeId: typeof stored["iconThemeId"] === "string" ? stored["iconThemeId"] : null,
        recentFolders: stringList(stored["recentFolders"]).slice(0, MAX_RECENT_FOLDERS),
        openFiles: parseOpenFiles(stored["openFiles"]),
        wordWrap: stored["wordWrap"] === true,
        fontSize: Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, fontSize)),
        dockLayout: stored["dockLayout"] ?? null,
        disabledExtensions: stringList(stored["disabledExtensions"]),
    };
}

function stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}
