import { describe, expect, it } from "vitest";
import { USER_SETTINGS, USER_SETTING_KEYS, defaultUserSettings, isDefaultValue, parseUserSettings } from "./settings-schema";

describe("settings schema", () => {
    it("gives every setting a heading to be listed under", () => {
        for (const key of USER_SETTING_KEYS) {
            expect(USER_SETTINGS[key].heading.trim(), key).not.toBe("");
        }
    });

    it("accepts every default value", () => {
        for (const key of USER_SETTING_KEYS) {
            const definition = USER_SETTINGS[key];
            expect(definition.parse(definition.defaultValue), key).toEqual(definition.defaultValue);
        }
    });

    it("falls back to defaults for missing, wrong and out of range values", () => {
        const parsed = parseUserSettings({ fontSize: "huge", tabSize: 99, wordWrap: "yes", autoSave: "sometimes", iconThemeId: 5 });
        const defaults = defaultUserSettings();
        expect(parsed.fontSize).toBe(defaults.fontSize);
        expect(parsed.tabSize).toBe(8);
        expect(parsed.wordWrap).toBe(false);
        expect(parsed.autoSave).toBe("off");
        expect(parsed.iconThemeId).toBeNull();
        expect(parsed.hiddenEntries).toEqual(defaults.hiddenEntries);
    });

    it("rounds numbers to the setting's step", () => {
        expect(USER_SETTINGS.fontSize.parse(13.6)).toBe(14);
        expect(USER_SETTINGS.uiZoom.parse(114)).toBe(110);
        expect(USER_SETTINGS.cornerRoundness.parse(84)).toBe(80);
        expect(USER_SETTINGS.cornerRoundness.parse(-20)).toBe(0);
        expect(USER_SETTINGS.cornerRoundness.parse(500)).toBe(200);
        expect(USER_SETTINGS.autoSaveDelay.parse("1234")).toBe(1200);
        expect(USER_SETTINGS.autoSaveDelay.parse("")).toBeUndefined();
        expect(USER_SETTINGS.tabSize.parse(Number.NaN)).toBeUndefined();
    });

    it("reads lists from text, dropping blanks and repeats", () => {
        expect(USER_SETTINGS.hiddenEntries.parse(" .git \n\nnode_modules, *.log\n.git")).toEqual([".git", "node_modules", "*.log"]);
        expect(USER_SETTINGS.hiddenEntries.parse("")).toEqual([]);
        expect(USER_SETTINGS.hiddenEntries.parse([1, 2])).toBeUndefined();
    });

    it("refuses font names that could break out of the CSS value", () => {
        expect(USER_SETTINGS.editorFontFamily.parse(" Fira Code, 'Noto Sans Mono' ")).toBe("Fira Code, 'Noto Sans Mono'");
        expect(USER_SETTINGS.editorFontFamily.parse("x; color: red")).toBeUndefined();
        expect(USER_SETTINGS.editorFontFamily.parse("url(evil)")).toBeUndefined();
    });

    it("keeps a stored value that is valid", () => {
        expect(parseUserSettings({ themeId: "my-theme", insertSpaces: false }).themeId).toBe("my-theme");
        expect(parseUserSettings({ insertSpaces: false }).insertSpaces).toBe(false);
    });

    it("tells default values apart", () => {
        expect(isDefaultValue("hiddenEntries", [".git", ".svn", ".hg", ".DS_Store", "Thumbs.db"])).toBe(true);
        expect(isDefaultValue("hiddenEntries", [".git"])).toBe(false);
        expect(isDefaultValue("iconThemeId", null)).toBe(true);
    });

    it("hands out defaults that callers cannot change", () => {
        defaultUserSettings().hiddenEntries.push("changed");
        expect(USER_SETTINGS.hiddenEntries.defaultValue).not.toContain("changed");
    });
});
