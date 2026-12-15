import { Emitter } from "../core/emitter";
import { parseOpenFiles, rememberOpenFiles, type OpenFilesByFolder, type OpenFilesRecord } from "../workspace/open-files";
import { USER_SETTINGS, defaultUserSettings, isDefaultValue, parseUserSettings, type UserSettingKey, type UserSettings } from "./settings-schema";

export { DEFAULT_THEME_ID, MAX_FONT_SIZE, MIN_FONT_SIZE } from "./settings-schema";

// State the app keeps for itself, beside the preferences shown on the Settings page.
interface AppState {
    recentFolders: string[];
    // The files that were open in each recent folder, reopened when the folder is opened again.
    openFiles: OpenFilesByFolder;
    // Which desktop views are open and their sizes; checked by parseLayoutState when read.
    workbenchLayout: unknown;
    // Ids of installed extensions the user turned off.
    disabledExtensions: string[];
    // Shortcuts the user changed, by command id; an empty string removes the shortcut.
    keybindings: Record<string, string>;
    // When Syntext last looked for a new release, in milliseconds since 1970; 0 means never.
    lastUpdateCheck: number;
    // The user closed the folder, so the next launch starts without one instead of reopening it.
    folderClosed: boolean;
}

export type SettingsData = UserSettings & AppState;

const MAX_RECENT_FOLDERS = 8;
const MAX_KEYBINDING_OVERRIDES = 500;
const MAX_KEYBINDING_LENGTH = 64;
const STORAGE_KEY = "syntext.settings.v1";

function defaultSettings(): SettingsData {
    return { ...defaultUserSettings(), recentFolders: [], openFiles: {}, workbenchLayout: null, disabledExtensions: [], keybindings: {}, lastUpdateCheck: 0, folderClosed: false };
}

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

    // Puts a preference from the Settings page back to its default value.
    reset(key: UserSettingKey): void {
        this.set(key, structuredClone(USER_SETTINGS[key].defaultValue));
    }

    isDefault(key: UserSettingKey): boolean {
        return isDefaultValue(key, this.data[key]);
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
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return defaultSettings();
    }
    const stored = raw as Record<string, unknown>;
    return {
        ...parseUserSettings(stored),
        recentFolders: stringList(stored["recentFolders"]).slice(0, MAX_RECENT_FOLDERS),
        openFiles: parseOpenFiles(stored["openFiles"]),
        workbenchLayout: stored["workbenchLayout"] ?? null,
        disabledExtensions: stringList(stored["disabledExtensions"]),
        keybindings: parseKeybindingOverrides(stored["keybindings"]),
        lastUpdateCheck: parseTimestamp(stored["lastUpdateCheck"]),
        folderClosed: stored["folderClosed"] === true,
    };
}

function parseTimestamp(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function parseKeybindingOverrides(value: unknown): Record<string, string> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return {};
    }
    const overrides: Record<string, string> = {};
    for (const [commandId, binding] of Object.entries(value).slice(0, MAX_KEYBINDING_OVERRIDES)) {
        if (commandId !== "__proto__" && typeof binding === "string" && binding.length <= MAX_KEYBINDING_LENGTH) {
            overrides[commandId] = binding;
        }
    }
    return overrides;
}
