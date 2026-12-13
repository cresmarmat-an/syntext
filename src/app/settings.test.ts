import { describe, expect, it } from "vitest";
import { Settings } from "./settings";

class MemoryStorage {
    private readonly items = new Map<string, string>();
    getItem(key: string): string | null {
        return this.items.get(key) ?? null;
    }
    setItem(key: string, value: string): void {
        this.items.set(key, value);
    }
}

const storageWith = (stored: string): Storage => {
    const storage = new MemoryStorage();
    storage.setItem("syntext.settings.v1", stored);
    return storage as unknown as Storage;
};

describe("settings", () => {
    it("starts from defaults when the stored settings are corrupt", () => {
        for (const stored of ["{not json", "[]", "42", "null"]) {
            const settings = new Settings(storageWith(stored));
            expect(settings.get("fontSize")).toBe(13);
            expect(settings.get("keybindings")).toEqual({});
        }
    });

    it("keeps valid values next to invalid ones", () => {
        const settings = new Settings(storageWith(JSON.stringify({ tabSize: 2, lineNumbers: "no", keybindings: { "file.save": "ctrl+shift+s", bad: 3 } })));
        expect(settings.get("tabSize")).toBe(2);
        expect(settings.get("lineNumbers")).toBe(true);
        expect(settings.get("keybindings")).toEqual({ "file.save": "ctrl+shift+s" });
    });

    it("resets a setting and reports whether it is the default", () => {
        const storage = storageWith("{}");
        const settings = new Settings(storage);
        const changed: string[] = [];
        settings.onDidChange.on((key) => changed.push(key));
        settings.set("tabSize", 2);
        expect(settings.isDefault("tabSize")).toBe(false);
        settings.reset("tabSize");
        expect(settings.get("tabSize")).toBe(4);
        expect(settings.isDefault("tabSize")).toBe(true);
        expect(changed).toEqual(["tabSize", "tabSize"]);
        expect(new Settings(storage).get("tabSize")).toBe(4);
    });
});
