import { describe, expect, it } from "vitest";
import { formatKeybinding, keybindingFromEvent, KeybindingSyntaxError, matchesKeybinding, parseKeybinding, sameKeybinding, serializeKeybinding } from "./keybinding";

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

    it("falls back to the physical key when the browser reports Unidentified", () => {
        const backTab = { ...event("Unidentified", { ctrlKey: true, shiftKey: true }), code: "Tab" };
        expect(matchesKeybinding(parseKeybinding("ctrl+shift+tab", false), backTab)).toBe(true);
        expect(matchesKeybinding(parseKeybinding("ctrl+tab", false), backTab)).toBe(false);
        expect(keybindingFromEvent(backTab)).toEqual({ ctrl: true, shift: true, alt: false, meta: false, key: "tab" });
        expect(keybindingFromEvent({ ...event("Unidentified"), code: "" })).toBeNull();
    });

    it("formats for display", () => {
        expect(formatKeybinding(parseKeybinding("ctrl+shift+p", false), false)).toBe("Ctrl+Shift+P");
        expect(formatKeybinding(parseKeybinding("mod+p", true), true)).toBe("⌘P");
        expect(formatKeybinding(parseKeybinding("alt+left", false), false)).toBe("Alt+Left");
    });
});

describe("recording keybindings", () => {
    it("ignores presses of modifiers alone", () => {
        expect(keybindingFromEvent(event("Control", { ctrlKey: true }))).toBeNull();
        expect(keybindingFromEvent(event("Shift", { shiftKey: true }))).toBeNull();
        expect(keybindingFromEvent(event("Dead"))).toBeNull();
    });

    it("records a key with its modifiers", () => {
        expect(keybindingFromEvent(event("P", { ctrlKey: true, shiftKey: true }))).toEqual({ ctrl: true, shift: true, alt: false, meta: false, key: "p" });
        expect(keybindingFromEvent(event("F5"))).toEqual({ ctrl: false, shift: false, alt: false, meta: false, key: "f5" });
    });

    it("writes bindings that parse back to the same binding", () => {
        const presses = [event("p", { ctrlKey: true, shiftKey: true }), event(" ", { ctrlKey: true }), event("+", { ctrlKey: true }), event("ArrowLeft", { altKey: true }), event("k", { metaKey: true })];
        for (const press of presses) {
            const binding = keybindingFromEvent(press);
            expect(binding).not.toBeNull();
            if (binding !== null) {
                expect(parseKeybinding(serializeKeybinding(binding), false)).toEqual(binding);
            }
        }
        expect(serializeKeybinding(parseKeybinding("mod+shift+p", false))).toBe("ctrl+shift+p");
        expect(serializeKeybinding(parseKeybinding("ctrl+space", false))).toBe("ctrl+space");
    });

    it("compares bindings field by field", () => {
        expect(sameKeybinding(parseKeybinding("ctrl+k", false), parseKeybinding("mod+k", false))).toBe(true);
        expect(sameKeybinding(parseKeybinding("ctrl+k", false), parseKeybinding("ctrl+shift+k", false))).toBe(false);
    });
});
