// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { CommandRegistry } from "../../app/command-registry";
import { Settings } from "../../app/settings";
import { Emitter } from "../../core/emitter";
import { backStack } from "../back-stack";
import { SettingsView } from "./settings-view";

function memoryStorage(): Storage {
    const items = new Map<string, string>();
    return {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, value),
    } as unknown as Storage;
}

function createView(mobile: boolean): SettingsView {
    return new SettingsView({
        settings: new Settings(memoryStorage()),
        commands: new CommandRegistry(false),
        isMac: false,
        mobile,
        canZoomWindow: !mobile,
        colorThemes: () => [],
        iconThemes: () => [],
        showExtensionsPanel: () => undefined,
        updates: { availableVersion: null, onDidChangeAvailable: new Emitter<void>(), currentVersion: async () => null, checkNow: async () => undefined, showAvailable: async () => undefined },
    });
}

// jsdom lays nothing out, so elements have no scrollTo; the page only uses it to reset scrolling.
beforeAll(() => {
    Element.prototype.scrollTo = () => undefined;
});

const card = (): HTMLElement => document.querySelector(".settings") as HTMLElement;
const visibleSections = (): string[] => [...document.querySelectorAll<HTMLElement>(".settings-section")].filter((section) => !section.hidden).map((section) => section.dataset["section"] ?? "");
const navButton = (label: string): HTMLButtonElement =>
    [...document.querySelectorAll<HTMLButtonElement>(".settings-nav-item")].find((button) => button.textContent === label) as HTMLButtonElement;

describe("SettingsView on phones", () => {
    let view: SettingsView | null = null;

    afterEach(() => {
        view?.close();
        view = null;
    });

    it("opens on the list of areas with no area's settings showing", () => {
        view = createView(true);
        view.open();
        expect(card().classList.contains("showing-section")).toBe(false);
        expect(document.querySelector(".settings-large-title")?.textContent).toBe("Settings");
        expect(visibleSections()).toEqual([]);
    });

    it("opens an area on its own screen, and Back returns to the list", () => {
        view = createView(true);
        view.open();
        navButton("Appearance").click();
        expect(card().classList.contains("showing-section")).toBe(true);
        expect(document.querySelector(".settings-large-title")?.textContent).toBe("Appearance");
        expect(visibleSections()).toEqual(["Appearance"]);

        expect(backStack.closeTop()).toBe(true);
        expect(card().classList.contains("showing-section")).toBe(false);
        expect(visibleSections()).toEqual([]);
        expect(view.isOpen).toBe(true);
    });

    it("names the screen in the bar for when its large title scrolls away", () => {
        view = createView(true);
        view.open();
        const compactTitle = (): string | null | undefined => document.querySelector(".settings-compact-title")?.textContent;
        expect(compactTitle()).toBe("Settings");
        navButton("Files").click();
        expect(compactTitle()).toBe("Files");

        const body = document.querySelector(".settings-body") as HTMLElement;
        body.scrollTop = 200;
        body.dispatchEvent(new Event("scroll"));
        expect(card().classList.contains("scrolled")).toBe(true);
        backStack.closeTop();
        expect(compactTitle()).toBe("Settings");
        expect(card().classList.contains("scrolled")).toBe(false);
    });

    it("searches every area from the list", () => {
        view = createView(true);
        view.open("word wrap");
        expect(card().classList.contains("searching")).toBe(true);
        expect(visibleSections()).toEqual(["Editor"]);
    });
});

const visibleGroupTitles = (): string[] =>
    [...document.querySelectorAll<HTMLElement>(".settings-section:not([hidden]) .settings-group:not([hidden]) .settings-group-title")].map((title) => title.textContent ?? "");

describe("SettingsView on the desktop", () => {
    it("shows the selected area beside the list", () => {
        const view = createView(false);
        view.open();
        expect(visibleSections()).toEqual(["Editor"]);
        navButton("Files").click();
        expect(visibleSections()).toEqual(["Files"]);
        view.close();
    });

    it("lists an area's settings in small headed groups", () => {
        const view = createView(false);
        view.open();
        expect(visibleGroupTitles()).toEqual(["Text", "Indentation", "Display", "Editing"]);
        view.close();
    });

    it("hides the groups a search leaves empty", () => {
        const view = createView(false);
        view.open("word wrap");
        expect(visibleGroupTitles()).toEqual(["Display"]);
        view.close();
    });
});
