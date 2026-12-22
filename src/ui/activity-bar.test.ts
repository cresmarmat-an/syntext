// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { CommandRegistry } from "../app/command-registry";
import { Emitter } from "../core/emitter";
import { ActivityBar } from "./activity-bar";
import type { UpdateNotice } from "./titlebar";

function setup(): { bar: ActivityBar; updates: UpdateNotice & { version: string | null; shown: number }; checks: () => number } {
    const commands = new CommandRegistry(false);
    let checkCount = 0;
    commands.register({ id: "help.checkForUpdates", title: "Check for Updates", category: "Help", run: () => void checkCount++ });
    const updates = {
        version: null as string | null,
        shown: 0,
        onDidChangeAvailable: new Emitter<void>(),
        get availableVersion(): string | null {
            return this.version;
        },
        async showAvailable(): Promise<void> {
            this.shown++;
        },
    };
    const bar = new ActivityBar({ items: [], commands, updates, onDidPick: () => undefined });
    return { bar, updates, checks: () => checkCount };
}

const updateButton = (bar: ActivityBar): HTMLButtonElement => bar.element.querySelector(".update-item") as HTMLButtonElement;

describe("ActivityBar update button", () => {
    it("checks for updates while none is known", () => {
        const { bar, updates, checks } = setup();
        expect(updateButton(bar).getAttribute("aria-label")).toBe("Check for Updates");
        updateButton(bar).click();
        expect(checks()).toBe(1);
        expect(updates.shown).toBe(0);
    });

    it("turns into an install button once a release is found", () => {
        const { bar, updates, checks } = setup();
        updates.version = "0.1.9";
        updates.onDidChangeAvailable.emit();
        expect(updateButton(bar).classList.contains("available")).toBe(true);
        expect(updateButton(bar).getAttribute("aria-label")).toBe("Install Syntext 0.1.9");
        updateButton(bar).click();
        expect(updates.shown).toBe(1);
        expect(checks()).toBe(0);
    });

    it("sits directly above Settings at the bottom of the strip", () => {
        const { bar } = setup();
        const labels = [...bar.element.querySelectorAll(".activity-section.bottom > button")].map((button) => button.getAttribute("aria-label"));
        expect(labels).toEqual(["Check for Updates", "Settings"]);
    });
});
