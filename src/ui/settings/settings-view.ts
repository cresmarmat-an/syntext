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
    readonly title: string;
    readonly element: HTMLElement;
    readonly navButton: HTMLButtonElement;
    // Applies the search and returns how many entries still show.
    filter(query: string): number;
}

/*
    The Settings page: preferences in tabs by area, applied as soon as they change. One tab
    shows at a time; a search looks through every tab and lists the matches under their
    tab names. Each changed setting has a Reset button that puts its default back.

    On phones the page works as a stack of screens: a list of the areas under a large
    "Settings" title, and each area on a screen of its own with a back button. Back, the
    button or the system gesture, returns to the list.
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
    private card: HTMLElement | null = null;
    private largeTitle: HTMLElement | null = null;
    // Phones: the screen's name small in the bar, shown once the large title scrolls away.
    private compactTitle: HTMLElement | null = null;
    // Phones scroll the whole screen, large title included, rather than the settings alone.
    private screenBody: HTMLElement | null = null;
    private backButton: HTMLButtonElement | null = null;
    // Phones only: the area whose screen is showing, or null while the list of areas shows.
    private mobileScreen: SectionId | null = null;
    private screenBack: Disposable | null = null;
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
        // On phones focus would raise the keyboard over the list, so only a search asks for it.
        if (!this.deps.mobile || query !== "") {
            this.search?.focus();
        }
    }

    // Opens the page with the search cleared, on one tab.
    openSection(id: SectionId): void {
        this.open();
        this.showSection(id);
    }

    close(): void {
        this.keyboard?.cancelRecording();
        for (const subscription of this.subscriptions.splice(0)) {
            subscription.dispose();
        }
        this.backdrop?.remove();
        this.backdrop = null;
        this.screenBack?.dispose();
        this.screenBack = null;
        this.mobileScreen = null;
        this.back?.dispose();
        this.back = null;
        this.card = null;
        this.largeTitle = null;
        this.compactTitle = null;
        this.screenBody = null;
        this.backButton = null;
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

    // On phones a tab opens as a screen of its own; on the desktop it shows beside the list.
    private showSection(id: SectionId): void {
        if (!this.deps.mobile) {
            this.select(id);
            return;
        }
        this.mobileScreen = id;
        this.screenBack?.dispose();
        this.screenBack = backStack.push(() => this.showSectionList());
        this.select(id);
        this.renderScreen();
    }

    private showSectionList(): void {
        this.mobileScreen = null;
        this.screenBack?.dispose();
        this.screenBack = null;
        this.setQuery("");
        this.renderScreen();
    }

    private renderScreen(): void {
        const screen = this.mobileScreen;
        const section = this.sections.find((candidate) => candidate.id === screen);
        this.card?.classList.toggle("showing-section", screen !== null);
        const title = section === undefined ? "Settings" : section.title;
        if (this.largeTitle !== null) {
            this.largeTitle.textContent = title;
        }
        if (this.compactTitle !== null) {
            this.compactTitle.textContent = title;
        }
        if (this.backButton !== null) {
            this.backButton.hidden = screen === null;
        }
        this.screenBody?.scrollTo({ top: 0 });
        this.card?.classList.remove("scrolled");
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
            section.navButton.addEventListener("click", () => this.showSection(section.id));
        }
        nav.addEventListener("keydown", (event) => this.moveTabFocus(event));
        if (!this.sections.some((section) => section.id === this.selected)) {
            this.selected = "Editor";
        }

        const close = iconButton({ icon: icon("close"), label: "Close settings", className: "settings-close", onClick: () => this.close() });
        const card = this.deps.mobile ? this.mobileCard(search, close, nav, content) : this.desktopCard(search, close, nav, content);
        this.card = card;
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
        this.renderScreen();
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

    private desktopCard(search: HTMLInputElement, close: HTMLButtonElement, nav: HTMLElement, content: HTMLElement): HTMLElement {
        return h(
            "div",
            { className: "settings card", attrs: { role: "dialog", "aria-modal": "true", "aria-label": "Settings", tabindex: "-1" } },
            h("div", { className: "settings-header" }, h("div", { className: "settings-title", text: "Settings" }), search, close),
            h("div", { className: "settings-body" }, nav, content),
        );
    }

    // Phones: a bar with Back and Close, the screen's large title, then the search and the list.
    private mobileCard(search: HTMLInputElement, close: HTMLButtonElement, nav: HTMLElement, content: HTMLElement): HTMLElement {
        const back = h("button", { className: "settings-back", attrs: { type: "button" } }, icon("chevronRight", "icon settings-back-chevron"), h("span", { text: "Settings" }));
        back.addEventListener("click", () => this.showSectionList());
        this.backButton = back;
        const largeTitle = h("h1", { className: "settings-large-title", text: "Settings" });
        this.largeTitle = largeTitle;
        const compactTitle = h("div", { className: "settings-compact-title", text: "Settings", attrs: { "aria-hidden": "true" } });
        this.compactTitle = compactTitle;
        const body = h("div", { className: "settings-body" }, largeTitle, h("div", { className: "settings-search-row" }, search), nav, content);
        this.screenBody = body;
        const card = h(
            "div",
            { className: "settings card settings-full", attrs: { role: "dialog", "aria-modal": "true", "aria-label": "Settings", tabindex: "-1" } },
            h("div", { className: "settings-header" }, back, compactTitle, close),
            body,
        );
        // Once the large title has scrolled under the bar, the bar shows the screen's name instead.
        body.addEventListener("scroll", () => card.classList.toggle("scrolled", body.scrollTop > largeTitle.offsetHeight), { passive: true });
        return card;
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
        // The phone's list of areas shows no area's settings until one is picked.
        const showingSection = !this.deps.mobile || this.mobileScreen !== null;
        this.card?.classList.toggle("searching", searching);
        for (const section of this.sections) {
            const count = section.filter(query);
            const active = !searching && showingSection && section.id === this.selected;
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
            // Reset comes first, so every control's right edge lines up in one column.
            h("div", { className: "settings-row-control" }, resetButton, control.element),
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

    /*
        One tab's settings, split into small groups by their heading (Text, Indentation and so
        on), in the order the schema lists them. A search hides the groups it leaves empty.
    */
    private groupSection(group: SettingGroup): Section {
        const rows = this.rows.filter((row) => USER_SETTINGS[row.key].group === group);
        const version = group === "Updates" ? this.versionRow() : null;
        const byHeading = new Map<string, SettingRow[]>();
        for (const row of rows) {
            const heading = USER_SETTINGS[row.key].heading;
            byHeading.set(heading, [...(byHeading.get(heading) ?? []), row]);
        }
        const groups = [...byHeading].map(([heading, groupRows], index) => {
            const holdsVersion = index === 0 && version !== null;
            const elements = [...(holdsVersion && version !== null ? [version] : []), ...groupRows.map((row) => row.element)];
            return { rows: groupRows, holdsVersion, element: settingsGroup(heading, elements) };
        });
        return this.section(
            group,
            groups.map((entry) => entry.element),
            (query) => {
                const versionVisible = version !== null && matchesQuery("updates version installed check for updates install new release", query);
                if (version !== null) {
                    version.hidden = !versionVisible;
                }
                let visible = versionVisible ? 1 : 0;
                for (const entry of groups) {
                    let matching = 0;
                    for (const row of entry.rows) {
                        const matches = matchesQuery(row.searchText, query);
                        row.element.hidden = !matches;
                        matching += matches ? 1 : 0;
                    }
                    entry.element.hidden = matching === 0 && !(entry.holdsVersion && versionVisible);
                    visible += matching;
                }
                return visible;
            },
        );
    }

    // The installed version, a button to look for a newer one, and one to install it once found.
    private versionRow(): HTMLElement {
        const { updates } = this.deps;
        const description = h("div", { className: "settings-row-description", text: "Looking up the installed version..." });
        const check = h("button", { className: "modal-button", attrs: { type: "button" } }, icon("download"), h("span", { text: "Check for Updates" }));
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
            [intro, settingsGroup(null, [keyboard.element])],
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
        return this.section("Extensions", [settingsGroup(null, [row])], (query) => {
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
            h("h2", { className: "settings-section-title", text: title }),
            ...children,
        );
        const navButton = h(
            "button",
            { className: "settings-nav-item", ...(title === id ? {} : { title }), attrs: { type: "button", id: tabId, role: "tab", "aria-controls": panelId } },
            h("span", { className: "settings-nav-icon" }, icon(SECTION_ICONS[id])),
            h("span", { className: "settings-nav-label", text: id }),
            this.deps.mobile ? icon("chevronRight", "icon settings-nav-chevron") : null,
        );
        return { id, title, element, navButton, filter };
    }
}

// A card of rows under an optional small heading, as in a grouped list.
function settingsGroup(heading: string | null, rows: HTMLElement[]): HTMLElement {
    return h("div", { className: "settings-group" }, heading === null ? null : h("h3", { className: "settings-group-title", text: heading }), h("div", { className: "settings-group-rows" }, ...rows));
}

function matchesQuery(text: string, query: string): boolean {
    return query === "" || query.split(/\s+/).every((word) => text.includes(word));
}
