import { describe, expect, it } from "vitest";
import { formatKeybinding, KeybindingSyntaxError, matchesKeybinding, parseKeybinding } from "./keybinding";

const event = (key: string, modifiers: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }> = {}) => ({
    key,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...modifiers,
});

describe("keybindings", () => {
    it("parses modifiers and aliases", () => {
        expect(parseKeybinding("Ctrl+Shift+P", false)).toEqual({ ctrl: true, shift: true, alt: false, meta: false, key: "p" });
        expect(parseKeybinding("alt+left", false).key).toBe("arrowleft");
        expect(parseKeybinding("ctrl++", false).key).toBe("+");
    });

    it("maps mod to Cmd on macOS and Ctrl elsewhere", () => {
        expect(parseKeybinding("mod+s", true).meta).toBe(true);
        expect(parseKeybinding("mod+s", false).ctrl).toBe(true);
    });

    it("rejects unknown modifiers and empty keys", () => {
        expect(() => parseKeybinding("hyper+k", false)).toThrow(KeybindingSyntaxError);
        expect(() => parseKeybinding("ctrl+", false)).toThrow(KeybindingSyntaxError);
        expect(() => parseKeybinding("", false)).toThrow(KeybindingSyntaxError);
    });

    it("matches keyboard events exactly", () => {
        const binding = parseKeybinding("ctrl+shift+f", false);
        expect(matchesKeybinding(binding, event("F", { ctrlKey: true, shiftKey: true }))).toBe(true);
        expect(matchesKeybinding(binding, event("f", { ctrlKey: true }))).toBe(false);
        expect(matchesKeybinding(binding, event("f", { ctrlKey: true, shiftKey: true, altKey: true }))).toBe(false);
        expect(matchesKeybinding(parseKeybinding("f12", false), event("F12"))).toBe(true);
    });

    it("formats for display", () => {
        expect(formatKeybinding(parseKeybinding("ctrl+shift+p", false), false)).toBe("Ctrl+Shift+P");
        expect(formatKeybinding(parseKeybinding("mod+p", true), true)).toBe("⌘P");
        expect(formatKeybinding(parseKeybinding("alt+left", false), false)).toBe("Alt+Left");
    });
});
