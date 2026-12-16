import type { CommandRegistry } from "../../app/command-registry";
import type { Settings } from "../../app/settings";
import { SETTING_GROUPS, USER_SETTINGS, USER_SETTING_KEYS, type SettingDefinition, type SettingGroup, type UserSettingKey } from "../../app/settings-schema";
import type { Disposable, Emitter } from "../../core/emitter";
import { backStack } from "../back-stack";
import { h, iconButton } from "../dom";
import { icon, type IconName } from "../icons";
import { KeyboardSection } from "./keyboard-section";
import { createControl, type SettingControlElement, type ThemeOption } from "./setting-controls";

// What the Updates tab needs from the update service.
export interface SettingsUpdates {
    readonly availableVersion: string | null;
    readonly onDidChangeAvailable: Emitter<void>;
    currentVersion(): Promise<string | null>;
    checkNow(): Promise<void>;
    showAvailable(): Promise<void>;
}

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
    updates: SettingsUpdates;
}

export type SectionId = SettingGroup | "Keyboard" | "Extensions";

const SECTION_ICONS: Record<SectionId, IconName> = {
    Editor: "edit",
    Appearance: "palette",
    Files: "files",
    Updates: "download",
    Keyboard: "keyboard",
    Extensions: "extensions",
};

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
    The Settings page: preferences in tabs by area, applied as soon as they change. One tab
    shows at a time; a search looks through every tab and lists the matches under their
    tab names. Each changed setting has a Reset button that puts its default back.
*/
export class SettingsView {
    private backdrop: HTMLElement | null = null;
    private back: Disposable | null = null;
    private search: HTMLInputElement | null = null;
    private keyboard: KeyboardSection | null = null;
    private sections: Section[] = [];
    private rows: SettingRow[] = [];
    private emptyMessage: HTMLElement | null = null;
    private content: HTMLElement | null = null;
    // Kept across openings, so the page comes back on the tab it was left on.
    private selected: SectionId = "Editor";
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

    // Opens the page with the search cleared, on one tab.
    openSection(id: SectionId): void {
        this.open();
        this.select(id);
    }

    close(): void {
        this.keyboard?.cancelRecording();
        for (const subscription of this.subscriptions.splice(0)) {
            subscription.dispose();
        }
        this.backdrop?.remove();
        this.backdrop = null;
        this.back?.dispose();
        this.back = null;
        this.search = null;
        this.keyboard = null;
        this.sections = [];
        this.rows = [];
        this.emptyMessage = null;
        this.content = null;
    }

    // Shows one tab and clears the search, which would otherwise list every tab's matches.
    private select(id: SectionId): void {
        this.selected = id;
        this.setQuery("");
        this.content?.scrollTo({ top: 0 });
    }

    // Arrow keys move between tabs, as in any tab list; Home and End jump to the ends.
    private moveTabFocus(event: KeyboardEvent): void {
        const buttons = this.sections.map((section) => section.navButton).filter((button) => !button.hidden);
        const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (current === -1) {
            return;
        }
        const next =
            event.key === "ArrowDown" || event.key === "ArrowRight"
                ? (current + 1) % buttons.length
                : event.key === "ArrowUp" || event.key === "ArrowLeft"
                  ? (current - 1 + buttons.length) % buttons.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? buttons.length - 1
                      : -1;
        if (next === -1) {
            return;
        }
        event.preventDefault();
        buttons[next]?.focus();
        buttons[next]?.click();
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
        const nav = h("nav", { className: "settings-nav", attrs: { role: "tablist", "aria-label": "Settings sections", "aria-orientation": this.deps.mobile ? "horizontal" : "vertical" } });
        this.sections = [
            ...SETTING_GROUPS.map((group) => this.groupSection(group)),
            ...(this.hasKeyboardSection ? [this.keyboardSection()] : []),
            this.extensionsSection(),
        ];
        const empty = h("div", { className: "settings-empty", text: "No settings match your search." });
        content.append(...this.sections.map((section) => section.element), empty);
        this.content = content;
        nav.append(...this.sections.map((section) => section.navButton));
        for (const section of this.sections) {
            section.navButton.addEventListener("click", () => this.select(section.id));
        }
        nav.addEventListener("keydown", (event) => this.moveTabFocus(event));
        if (!this.sections.some((section) => section.id === this.selected)) {
            this.selected = "Editor";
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
        this.back = backStack.push(() => this.close());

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
        const searching = query !== "";
        let total = 0;
        for (const section of this.sections) {
            const count = section.filter(query);
            const active = !searching && section.id === this.selected;
            section.element.hidden = searching ? count === 0 : !active;
            section.element.classList.toggle("searching", searching);
            section.navButton.hidden = searching && count === 0;
            section.navButton.classList.toggle("active", active);
            section.navButton.setAttribute("aria-selected", String(active));
            section.navButton.tabIndex = active || searching ? 0 : -1;
            total += count;
        }
        if (this.emptyMessage !== null) {
            this.emptyMessage.hidden = !searching || total > 0;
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
        const version = group === "Updates" ? this.versionRow() : null;
        const elements = version === null ? rows.map((row) => row.element) : [version, ...rows.map((row) => row.element)];
        return this.section(group, elements, (query) => {
            let visible = 0;
            if (version !== null) {
                const matches = matchesQuery("updates version installed check for updates install new release", query);
                version.hidden = !matches;
                visible += matches ? 1 : 0;
            }
            for (const row of rows) {
                const matches = matchesQuery(row.searchText, query);
                row.element.hidden = !matches;
                visible += matches ? 1 : 0;
            }
            return visible;
        });
    }

    // The installed version, a button to look for a newer one, and one to install it once found.
    private versionRow(): HTMLElement {
        const { updates } = this.deps;
        const description = h("div", { className: "settings-row-description", text: "Looking up the installed version..." });
        const check = h("button", { className: "modal-button", attrs: { type: "button" } }, icon("refresh"), h("span", { text: "Check for Updates" }));
        const installLabel = h("span");
        const install = h("button", { className: "modal-button primary", attrs: { type: "button" } }, icon("download"), installLabel);
        check.addEventListener("click", () => {
            check.disabled = true;
            void updates.checkNow().finally(() => {
                check.disabled = false;
            });
        });
        install.addEventListener("click", () => {
            this.close();
            void updates.showAvailable();
        });
        const refreshInstall = (): void => {
            const available = updates.availableVersion;
            install.hidden = available === null;
            installLabel.textContent = available === null ? "" : `Install ${available}`;
        };
        refreshInstall();
        this.subscriptions.push(updates.onDidChangeAvailable.on(refreshInstall));
        void updates.currentVersion().then((version) => {
            description.textContent = version === null ? "This preview cannot tell which version it is." : `You have Syntext ${version}.`;
        });
        return h(
            "div",
            { className: "settings-row settings-version" },
            h("div", { className: "settings-row-text" }, h("div", { className: "settings-row-label", text: "Version" }), description),
            h("div", { className: "settings-row-control settings-row-buttons" }, install, check),
        );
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
        const tabId = `settings-tab-${id.toLowerCase()}`;
        const panelId = `settings-panel-${id.toLowerCase()}`;
        const element = h(
            "section",
            { className: "settings-section", dataset: { section: id }, attrs: { id: panelId, role: "tabpanel", "aria-labelledby": tabId } },
            h("h2", { className: "settings-section-title" }, icon(SECTION_ICONS[id]), h("span", { text: title })),
            ...children,
        );
        const navButton = h(
            "button",
            { className: "settings-nav-item", ...(title === id ? {} : { title }), attrs: { type: "button", id: tabId, role: "tab", "aria-controls": panelId } },
            icon(SECTION_ICONS[id]),
            h("span", { text: id }),
        );
        return { id, element, navButton, filter };
    }
}

function matchesQuery(text: string, query: string): boolean {
    return query === "" || query.split(/\s+/).every((word) => text.includes(word));
}
