import type { CommandRegistry } from "../../app/command-registry";
import type { Settings } from "../../app/settings";
import { SETTING_GROUPS, USER_SETTINGS, USER_SETTING_KEYS, type SettingDefinition, type SettingGroup, type UserSettingKey } from "../../app/settings-schema";
import type { Disposable } from "../../core/emitter";
import { h, iconButton } from "../dom";
import { icon } from "../icons";
import { KeyboardSection } from "./keyboard-section";
import { createControl, type SettingControlElement, type ThemeOption } from "./setting-controls";

export interface SettingsViewDeps {
    settings: Settings;
    commands: CommandRegistry;
    isMac: boolean;
    // Phones get a full-screen page and no keyboard shortcuts section.
    mobile: boolean;
    // Window zoom needs the desktop app.
    canZoomWindow: boolean;
    colorThemes(): ThemeOption[];
    iconThemes(): ThemeOption[];
    showExtensionsPanel(): void;
}

export type SectionId = SettingGroup | "Keyboard" | "Extensions";

interface SettingRow {
    readonly key: UserSettingKey;
    readonly element: HTMLElement;
    readonly control: SettingControlElement;
    readonly resetButton: HTMLButtonElement;
    readonly searchText: string;
}

interface Section {
    readonly id: SectionId;
    readonly element: HTMLElement;
    readonly navButton: HTMLButtonElement;
    // Applies the search and returns how many entries still show.
    filter(query: string): number;
}

/*
    The Settings page: every preference grouped by area, searchable, applied as soon as it
    changes. Each changed setting has a Reset button that puts its default back.
*/
export class SettingsView {
    private backdrop: HTMLElement | null = null;
    private search: HTMLInputElement | null = null;
    private keyboard: KeyboardSection | null = null;
    private sections: Section[] = [];
    private rows: SettingRow[] = [];
    private emptyMessage: HTMLElement | null = null;
    private readonly subscriptions: Disposable[] = [];

    constructor(private readonly deps: SettingsViewDeps) {}

    // Phones have no keyboard shortcuts, so the page leaves that section out there.
    get hasKeyboardSection(): boolean {
        return !this.deps.mobile;
    }

    get isOpen(): boolean {
        return this.backdrop !== null;
    }

    open(query = ""): void {
        if (this.backdrop !== null) {
            this.setQuery(query);
            this.search?.focus();
            return;
        }
        this.build();
        this.setQuery(query);
        this.search?.focus();
    }

    // Opens the page with the search cleared, scrolled to one section.
    openSection(id: SectionId): void {
        this.open();
        this.setQuery("");
        this.sections.find((section) => section.id === id)?.element.scrollIntoView({ block: "start" });
    }

    close(): void {
        this.keyboard?.cancelRecording();
        for (const subscription of this.subscriptions.splice(0)) {
            subscription.dispose();
        }
        this.backdrop?.remove();
        this.backdrop = null;
        this.search = null;
        this.keyboard = null;
        this.sections = [];
        this.rows = [];
        this.emptyMessage = null;
    }

    private build(): void {
        const search = h("input", {
            className: "settings-search",
            attrs: { type: "search", placeholder: "Search settings", spellcheck: "false", autocomplete: "off", "aria-label": "Search settings" },
        });
        search.addEventListener("input", () => this.applyQuery(search.value));
        this.search = search;

        this.rows = USER_SETTING_KEYS.filter((key) => this.deps.canZoomWindow || !USER_SETTINGS[key].desktopOnly).map((key) => this.renderRow(key));
        const content = h("div", { className: "settings-content" });
        const nav = h("nav", { className: "settings-nav", attrs: { "aria-label": "Settings sections" } });
        this.sections = [
            ...SETTING_GROUPS.map((group) => this.groupSection(group)),
            ...(this.hasKeyboardSection ? [this.keyboardSection()] : []),
            this.extensionsSection(),
        ];
        const empty = h("div", { className: "settings-empty", text: "No settings match your search." });
        content.append(...this.sections.map((section) => section.element), empty);
        nav.append(...this.sections.map((section) => section.navButton));
        for (const section of this.sections) {
            section.navButton.addEventListener("click", () => section.element.scrollIntoView({ block: "start", behavior: "smooth" }));
        }

        const close = iconButton({ icon: icon("close"), label: "Close settings", className: "settings-close", onClick: () => this.close() });
        const card = h(
            "div",
            { className: `settings card${this.deps.mobile ? " settings-full" : ""}`, attrs: { role: "dialog", "aria-modal": "true", "aria-label": "Settings", tabindex: "-1" } },
            h("div", { className: "settings-header" }, h("div", { className: "settings-title", text: "Settings" }), search, close),
            h("div", { className: "settings-body" }, nav, content),
        );
        const backdrop = h("div", { className: "modal-backdrop settings-backdrop" }, card);
        backdrop.addEventListener("mousedown", (event) => {
            if (event.target === backdrop) {
                this.close();
            }
        });
        backdrop.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                event.stopPropagation();
                if (search.value !== "" && document.activeElement === search) {
                    this.setQuery("");
                } else {
                    this.close();
                }
            }
        });
        document.body.append(backdrop);
        this.backdrop = backdrop;

        this.subscriptions.push(
            this.deps.settings.onDidChange.on((key) => this.refreshRow(key)),
            // Recorded shortcuts and extension commands both change what the keyboard list shows.
            this.deps.commands.onDidChange.on(() => {
                this.keyboard?.render();
                this.applyQuery(search.value);
            }),
        );
        this.emptyMessage = empty;
    }

    private setQuery(query: string): void {
        if (this.search !== null) {
            this.search.value = query;
        }
        this.applyQuery(query);
    }

    private applyQuery(rawQuery: string): void {
        const query = rawQuery.trim().toLowerCase();
        let total = 0;
        for (const section of this.sections) {
            const count = section.filter(query);
            section.element.hidden = count === 0;
            section.navButton.hidden = count === 0;
            total += count;
        }
        if (this.emptyMessage !== null) {
            this.emptyMessage.hidden = total > 0;
        }
    }

    private refreshRow(key: string): void {
        const row = this.rows.find((candidate) => candidate.key === key);
        if (row !== undefined) {
            row.control.refresh();
            this.updateReset(row);
        }
    }

    private renderRow(key: UserSettingKey): SettingRow {
        const definition: SettingDefinition<unknown> = USER_SETTINGS[key];
        const { settings } = this.deps;
        const control = createControl(definition.control, definition.label, {
            read: () => settings.get(key),
            write: (raw) => {
                const value = definition.parse(raw);
                if (value === undefined) {
                    return false;
                }
                settings.set(key, value as never);
                return true;
            },
            colorThemes: () => this.deps.colorThemes(),
            iconThemes: () => this.deps.iconThemes(),
        });
        const resetButton = iconButton({ icon: icon("undo"), label: `Reset ${definition.label} to its default`, className: "settings-reset", onClick: () => settings.reset(key) });
        const element = h(
            "div",
            { className: `settings-row settings-row-${definition.control.kind}`, dataset: { setting: key } },
            h("div", { className: "settings-row-text" }, h("div", { className: "settings-row-label", text: definition.label }), h("div", { className: "settings-row-description", text: definition.description })),
            h("div", { className: "settings-row-control" }, control.element, resetButton),
        );
        const searchText = [definition.group, definition.label, definition.description, ...definition.keywords].join(" ").toLowerCase();
        const row: SettingRow = { key, element, control, resetButton, searchText };
        this.updateReset(row);
        return row;
    }

    private updateReset(row: SettingRow): void {
        const changed = !this.deps.settings.isDefault(row.key);
        // Hidden by visibility, so controls keep their place as settings change.
        row.resetButton.classList.toggle("unchanged", !changed);
        row.resetButton.tabIndex = changed ? 0 : -1;
        row.resetButton.setAttribute("aria-hidden", String(!changed));
        row.element.classList.toggle("modified", changed);
    }

    private groupSection(group: SettingGroup): Section {
        const rows = this.rows.filter((row) => USER_SETTINGS[row.key].group === group);
        return this.section(group, rows.map((row) => row.element), (query) => {
            let visible = 0;
            for (const row of rows) {
                const matches = matchesQuery(row.searchText, query);
                row.element.hidden = !matches;
                visible += matches ? 1 : 0;
            }
            return visible;
        });
    }

    private keyboardSection(): Section {
        const keyboard = new KeyboardSection({ settings: this.deps.settings, commands: this.deps.commands, isMac: this.deps.isMac });
        this.keyboard = keyboard;
        const intro = h("div", { className: "settings-section-intro", text: "Shortcuts for the commands in the command palette. Shortcuts inside the editor, such as Ctrl+F, are not listed here." });
        return this.section(
            "Keyboard",
            [intro, keyboard.element],
            // Searching for the section itself lists every shortcut.
            (query) => keyboard.filter(matchesQuery("keyboard shortcuts keybindings keys", query) ? "" : query),
            "Keyboard shortcuts",
        );
    }

    private extensionsSection(): Section {
        const open = h("button", { className: "modal-button default", text: "Open Extensions panel", attrs: { type: "button" } });
        open.addEventListener("click", () => {
            this.close();
            this.deps.showExtensionsPanel();
        });
        const row = h(
            "div",
            { className: "settings-row" },
            h(
                "div",
                { className: "settings-row-text" },
                h("div", { className: "settings-row-label", text: "Installed extensions" }),
                h("div", { className: "settings-row-description", text: "Install, enable, disable and remove extensions in the Extensions panel." }),
            ),
            h("div", { className: "settings-row-control" }, open),
        );
        return this.section("Extensions", [row], (query) => {
            const matches = matchesQuery("extensions installed enable disable remove uninstall plugins", query);
            row.hidden = !matches;
            return matches ? 1 : 0;
        });
    }

    private section(id: SectionId, children: HTMLElement[], filter: (query: string) => number, title: string = id): Section {
        const element = h("section", { className: "settings-section", dataset: { section: id } }, h("h2", { className: "settings-section-title", text: title }), ...children);
        const navButton = h("button", { className: "settings-nav-item", text: title, attrs: { type: "button" } });
        return { id, element, navButton, filter };
    }
}

function matchesQuery(text: string, query: string): boolean {
    return query === "" || query.split(/\s+/).every((word) => text.includes(word));
}
