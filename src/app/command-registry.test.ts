import { describe, expect, it } from "vitest";
import { parseKeybinding } from "../core/keybinding";
import { CommandRegistry } from "./command-registry";

const press = (key: string, ctrlKey = false, shiftKey = false) => ({ key, ctrlKey, shiftKey, altKey: false, metaKey: false });

function registryWith(...ids: Array<[string, string | undefined]>): CommandRegistry {
    const registry = new CommandRegistry(false);
    for (const [id, keybinding] of ids) {
        registry.register({ id, title: id, category: "Test", ...(keybinding === undefined ? {} : { keybinding }), run: () => undefined });
    }
    return registry;
}

describe("command keybinding overrides", () => {
    it("uses the user's shortcut in place of the default", () => {
        const registry = registryWith(["save", "mod+s"]);
        registry.setKeybindingOverrides({ save: "ctrl+shift+s" });
        expect(registry.commandForKey(press("s", true))).toBeNull();
        expect(registry.commandForKey(press("S", true, true))).toBe("save");
        const [entry] = registry.entries();
        expect(entry).toMatchObject({ shortcut: "Ctrl+Shift+S", defaultShortcut: "Ctrl+S", customized: true });
    });

    it("removes a shortcut with an empty override", () => {
        const registry = registryWith(["save", "mod+s"]);
        registry.setKeybindingOverrides({ save: "" });
        expect(registry.commandForKey(press("s", true))).toBeNull();
        expect(registry.shortcutFor("save")).toBeNull();
    });

    it("keeps the default for an override that does not parse", () => {
        const registry = registryWith(["save", "mod+s"]);
        registry.setKeybindingOverrides({ save: "hyper+s" });
        expect(registry.shortcutFor("save")).toBe("Ctrl+S");
    });

    it("applies overrides to commands registered later, and restores defaults", () => {
        const registry = new CommandRegistry(false);
        registry.setKeybindingOverrides({ late: "f6" });
        registry.register({ id: "late", title: "Late", category: "Test", keybinding: "f5", run: () => undefined });
        expect(registry.shortcutFor("late")).toBe("F6");
        registry.setKeybindingOverrides({});
        expect(registry.shortcutFor("late")).toBe("F5");
        expect(registry.entries()[0]?.customized).toBe(false);
    });

    it("finds other commands using a binding", () => {
        const registry = registryWith(["one", "ctrl+k"], ["two", "ctrl+k"], ["three", undefined]);
        const conflicts = registry.commandsUsing(parseKeybinding("ctrl+k", false), "one");
        expect(conflicts.map((entry) => entry.id)).toEqual(["two"]);
    });
});
