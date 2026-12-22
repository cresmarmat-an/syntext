/*
    The preferences a user can change on the Settings page. Each one is described once here:
    the page builds its rows from these definitions, the stored settings are checked against
    them on load, and Reset restores their defaults.
*/

export const DEFAULT_THEME_ID = "syntext-dark";
export const MIN_FONT_SIZE = 10;
export const MAX_FONT_SIZE = 28;

export type SettingGroup = "Editor" | "Appearance" | "Files" | "Updates";
export const SETTING_GROUPS: readonly SettingGroup[] = ["Editor", "Appearance", "Files", "Updates"];

export type AutoSaveMode = "off" | "afterDelay" | "onFocusChange";
export type LineEndingChoice = "lf" | "crlf";
export type SideBarPosition = "left" | "right";

export interface UserSettings {
    editorFontFamily: string;
    fontSize: number;
    tabSize: number;
    insertSpaces: boolean;
    wordWrap: boolean;
    lineNumbers: boolean;
    highlightActiveLine: boolean;
    showBreadcrumbs: boolean;
    bracketMatching: boolean;
    autoCloseBrackets: boolean;
    themeId: string;
    iconThemeId: string | null;
    uiZoom: number;
    cornerRoundness: number;
    sideBarPosition: SideBarPosition;
    autoSave: AutoSaveMode;
    autoSaveDelay: number;
    trimTrailingWhitespace: boolean;
    insertFinalNewline: boolean;
    newFileLineEnding: LineEndingChoice;
    hiddenEntries: string[];
    checkForUpdates: boolean;
}

export type UserSettingKey = keyof UserSettings;

export type SettingControl =
    | { kind: "toggle" }
    | { kind: "number"; min: number; max: number; step: number; unit: string }
    | { kind: "choice"; options: ReadonlyArray<{ value: string; label: string }> }
    | { kind: "text"; placeholder: string }
    | { kind: "list"; placeholder: string }
    | { kind: "colorTheme" }
    | { kind: "iconTheme" };

export interface SettingDefinition<T> {
    group: SettingGroup;
    // The small heading the setting is listed under within its group, such as Indentation.
    heading: string;
    label: string;
    description: string;
    // Extra words the search matches, for settings people know by another name.
    keywords: readonly string[];
    defaultValue: T;
    control: SettingControl;
    // Settings that only work in the desktop app, such as zooming the window.
    desktopOnly: boolean;
    // The stored or entered value as a valid setting, or undefined when it cannot be used.
    parse(raw: unknown): T | undefined;
}

interface SettingMeta {
    group: SettingGroup;
    heading: string;
    label: string;
    description: string;
    keywords?: readonly string[];
    desktopOnly?: boolean;
}

function definition<T>(meta: SettingMeta, defaultValue: T, control: SettingControl, parse: (raw: unknown) => T | undefined): SettingDefinition<T> {
    return { ...meta, keywords: meta.keywords ?? [], desktopOnly: meta.desktopOnly ?? false, defaultValue, control, parse };
}

function booleanSetting(meta: SettingMeta, defaultValue: boolean): SettingDefinition<boolean> {
    return definition(meta, defaultValue, { kind: "toggle" }, (raw) => (typeof raw === "boolean" ? raw : undefined));
}

// Numbers are rounded to the step and kept in range, so a hand-edited value still works.
function numberSetting(meta: SettingMeta, defaultValue: number, range: { min: number; max: number; step: number; unit: string }): SettingDefinition<number> {
    return definition(meta, defaultValue, { kind: "number", ...range }, (raw) => {
        const value = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
        if (typeof value !== "number" || !Number.isFinite(value)) {
            return undefined;
        }
        const stepped = Math.round(value / range.step) * range.step;
        return Math.min(range.max, Math.max(range.min, stepped));
    });
}

function choiceSetting<T extends string>(meta: SettingMeta, defaultValue: T, options: ReadonlyArray<{ value: T; label: string }>): SettingDefinition<T> {
    return definition(meta, defaultValue, { kind: "choice", options }, (raw) => options.find((option) => option.value === raw)?.value);
}

// Text that goes into a CSS value, so characters that could end the value are refused.
const UNSAFE_CSS_TEXT = /[;{}()<>\\]/;

function cssTextSetting(meta: SettingMeta, defaultValue: string, placeholder: string, maxLength: number): SettingDefinition<string> {
    return definition(meta, defaultValue, { kind: "text", placeholder }, (raw) =>
        typeof raw === "string" && raw.length <= maxLength && !UNSAFE_CSS_TEXT.test(raw) ? raw.trim() : undefined,
    );
}

// A list is entered one item per line or separated by commas; blank and repeated items are dropped.
function listSetting(meta: SettingMeta, defaultValue: string[], placeholder: string, limits: { maxItems: number; maxLength: number }): SettingDefinition<string[]> {
    return definition(meta, defaultValue, { kind: "list", placeholder }, (raw) => {
        const items = typeof raw === "string" ? raw.split(/[\n,]/) : Array.isArray(raw) ? raw : null;
        if (items === null || !items.every((item) => typeof item === "string")) {
            return undefined;
        }
        const cleaned = [...new Set(items.map((item) => item.trim()).filter((item) => item.length > 0 && item.length <= limits.maxLength))];
        return cleaned.slice(0, limits.maxItems);
    });
}

const FONT_FAMILY_MAX_LENGTH = 200;
const THEME_ID_MAX_LENGTH = 200;

export const USER_SETTINGS: { readonly [K in UserSettingKey]: SettingDefinition<UserSettings[K]> } = {
    editorFontFamily: cssTextSetting(
        { group: "Editor", heading: "Text", label: "Font family", description: "Fonts for the editor, in order of preference. Leave empty for the built-in monospace font.", keywords: ["typeface"] },
        "",
        "JetBrains Mono, Fira Code, monospace",
        FONT_FAMILY_MAX_LENGTH,
    ),
    fontSize: numberSetting({ group: "Editor", heading: "Text", label: "Font size", description: "Size of the editor text. Ctrl+= and Ctrl+- change it, Ctrl+0 resets it, and so do Ctrl+wheel and pinching the editor.", keywords: ["zoom", "text size"] }, 13, {
        min: MIN_FONT_SIZE,
        max: MAX_FONT_SIZE,
        step: 1,
        unit: "px",
    }),
    tabSize: numberSetting({ group: "Editor", heading: "Indentation", label: "Tab size", description: "How many columns one indent level and one tab character take.", keywords: ["indent", "indentation", "width"] }, 4, {
        min: 1,
        max: 8,
        step: 1,
        unit: "columns",
    }),
    insertSpaces: booleanSetting({ group: "Editor", heading: "Indentation", label: "Indent with spaces", description: "Tab and automatic indentation insert spaces. Turn off to insert tab characters.", keywords: ["indent", "tabs", "soft tabs"] }, true),
    wordWrap: booleanSetting({ group: "Editor", heading: "Display", label: "Word wrap", description: "Wrap long lines at the edge of the editor. Alt+Z toggles it.", keywords: ["wrap", "line wrap"] }, false),
    lineNumbers: booleanSetting({ group: "Editor", heading: "Display", label: "Line numbers", description: "Show line numbers beside the text.", keywords: ["gutter"] }, true),
    highlightActiveLine: booleanSetting({ group: "Editor", heading: "Display", label: "Highlight current line", description: "Shade the line the cursor is on.", keywords: ["cursor line", "active line"] }, true),
    showBreadcrumbs: booleanSetting({ group: "Editor", heading: "Display", label: "Breadcrumbs", description: "Show the open file's folder path above the editor.", keywords: ["path", "navigation bar"], desktopOnly: true }, true),
    bracketMatching: booleanSetting({ group: "Editor", heading: "Editing", label: "Bracket matching", description: "Highlight the bracket that matches the one at the cursor.", keywords: ["parentheses", "braces"] }, true),
    autoCloseBrackets: booleanSetting({ group: "Editor", heading: "Editing", label: "Auto-close brackets and quotes", description: "Typing an opening bracket or quote adds the closing one.", keywords: ["pairs", "parentheses", "autoclose"] }, true),
    themeId: definition({ group: "Appearance", heading: "Theme", label: "Color theme", description: "Colors of the editor and the rest of Syntext. Installed extensions can add more.", keywords: ["dark", "light", "colors"] }, DEFAULT_THEME_ID, { kind: "colorTheme" }, (raw) =>
        typeof raw === "string" && raw.length > 0 && raw.length <= THEME_ID_MAX_LENGTH ? raw : undefined,
    ),
    iconThemeId: definition({ group: "Appearance", heading: "Theme", label: "File icon theme", description: "Icons beside files in the explorer and on tabs.", keywords: ["icons"] }, null, { kind: "iconTheme" }, (raw) =>
        raw === null || (typeof raw === "string" && raw.length > 0 && raw.length <= THEME_ID_MAX_LENGTH) ? raw : undefined,
    ),
    uiZoom: numberSetting({ group: "Appearance", heading: "Window", label: "Window zoom", description: "Make everything in the window larger or smaller, panels and menus included.", keywords: ["scale", "size", "interface"], desktopOnly: true }, 100, {
        min: 70,
        max: 160,
        step: 10,
        unit: "%",
    }),
    cornerRoundness: numberSetting(
        {
            group: "Appearance",
            heading: "Window",
            label: "Corner roundness",
            description: "How round the corners of panels, buttons, tabs, menus and dialogs are. 0% makes them square, 100% is the default and 200% the roundest.",
            keywords: ["radius", "rounded", "corners", "edges", "square"],
        },
        100,
        { min: 0, max: 200, step: 10, unit: "%" },
    ),
    sideBarPosition: choiceSetting({ group: "Appearance", heading: "Window", label: "Side bar position", description: "Which side of the window the view icons and the side bar sit on.", keywords: ["explorer", "layout", "activity"], desktopOnly: true }, "left", [
        { value: "left", label: "Left" },
        { value: "right", label: "Right" },
    ]),
    autoSave: choiceSetting({ group: "Files", heading: "Saving", label: "Auto save", description: "Save changed files without pressing Ctrl+S.", keywords: ["save"] }, "off", [
        { value: "off", label: "Off" },
        { value: "afterDelay", label: "After a short pause in typing" },
        { value: "onFocusChange", label: "When Syntext loses focus" },
    ]),
    autoSaveDelay: numberSetting({ group: "Files", heading: "Saving", label: "Auto save delay", description: "How long to wait after the last change before saving, when auto save waits for a pause.", keywords: ["save", "pause"] }, 1000, {
        min: 200,
        max: 10_000,
        step: 100,
        unit: "ms",
    }),
    trimTrailingWhitespace: booleanSetting({ group: "Files", heading: "Saving", label: "Trim trailing whitespace", description: "Remove spaces and tabs at the ends of lines when you save. Auto save after a pause skips this, so it never eats a space you just typed.", keywords: ["whitespace", "spaces", "save"] }, false),
    insertFinalNewline: booleanSetting({ group: "Files", heading: "Saving", label: "End files with a newline", description: "Add a line break at the end of the file when you save, if it has none.", keywords: ["newline", "eof", "save"] }, false),
    newFileLineEnding: choiceSetting({ group: "Files", heading: "New files", label: "Line endings for new files", description: "Used for files that have no line breaks yet. Existing files keep the line endings they have.", keywords: ["crlf", "lf", "eol", "newline"] }, "lf", [
        { value: "lf", label: "LF (Linux, macOS)" },
        { value: "crlf", label: "CRLF (Windows)" },
    ]),
    hiddenEntries: listSetting(
        { group: "Files", heading: "Explorer", label: "Hidden files and folders", description: "Names the explorer and Go to File leave out, one per line. * matches any run of characters, as in *.log.", keywords: ["exclude", "ignore", "explorer"] },
        [".git", ".svn", ".hg", ".DS_Store", "Thumbs.db"],
        ".git\nnode_modules\n*.log",
        { maxItems: 100, maxLength: 200 },
    ),
    checkForUpdates: booleanSetting(
        {
            group: "Updates",
            heading: "Updates",
            label: "Check for updates",
            description: "Look for a newer Syntext release on GitHub at launch and every few hours, and show an install button beside the window buttons when one is out. A notice comes at most once a day, and nothing installs without your yes.",
            keywords: ["update", "release", "version", "upgrade"],
        },
        true,
    ),
};

export const USER_SETTING_KEYS = Object.keys(USER_SETTINGS) as UserSettingKey[];

export function defaultUserSettings(): UserSettings {
    const defaults = {} as Record<UserSettingKey, unknown>;
    for (const key of USER_SETTING_KEYS) {
        defaults[key] = structuredClone(USER_SETTINGS[key].defaultValue);
    }
    return defaults as UserSettings;
}

// Reads every preference from stored data, using the default for any value that is missing or invalid.
export function parseUserSettings(stored: Readonly<Record<string, unknown>>): UserSettings {
    const result = defaultUserSettings() as Record<UserSettingKey, unknown>;
    for (const key of USER_SETTING_KEYS) {
        if (!Object.hasOwn(stored, key)) {
            continue;
        }
        const parsed = USER_SETTINGS[key].parse(stored[key]);
        if (parsed !== undefined) {
            result[key] = parsed;
        }
    }
    return result as UserSettings;
}

export function isDefaultValue<K extends UserSettingKey>(key: K, value: UserSettings[K]): boolean {
    return JSON.stringify(value) === JSON.stringify(USER_SETTINGS[key].defaultValue);
}
