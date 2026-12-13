import type { CommandEntry, CommandRegistry } from "../../app/command-registry";
import type { Settings } from "../../app/settings";
import { formatKeybinding, keybindingFromEvent, serializeKeybinding, type Keybinding } from "../../core/keybinding";
import { h } from "../dom";
import { showChoice } from "../modal";

export interface KeyboardSectionDeps {
    settings: Settings;
    commands: CommandRegistry;
    isMac: boolean;
}

interface ShortcutRow {
    readonly element: HTMLElement;
    readonly entry: CommandEntry;
    readonly changeButton: HTMLButtonElement;
}

/*
    Lists every command with its shortcut and lets the user record a new one, remove it or put
    the default back. Changes are stored as overrides, so a later default change still reaches
    commands the user never touched.
*/
export class KeyboardSection {
    readonly element: HTMLElement;
    private readonly list: HTMLElement;
    private rows: ShortcutRow[] = [];
    private query = "";
    private stopRecording: (() => void) | null = null;
    // The command whose row gets focus back after the list is rebuilt for its change.
    private focusAfterRender: string | null = null;

    constructor(private readonly deps: KeyboardSectionDeps) {
        this.list = h("div", { className: "settings-shortcuts" });
        this.element = h("div", { className: "settings-shortcuts-wrap" }, this.list);
        this.render();
    }

    get isRecording(): boolean {
        return this.stopRecording !== null;
    }

    // Shows only commands whose name, category or shortcut contains the search text. Returns the match count.
    filter(query: string): number {
        this.query = query;
        let visible = 0;
        for (const row of this.rows) {
            const matches = rowMatches(row.entry, query);
            row.element.hidden = !matches;
            visible += matches ? 1 : 0;
        }
        return visible;
    }

    // Re-reads the commands, after a shortcut or an extension's commands changed.
    render(): void {
        this.cancelRecording();
        this.rows = this.deps.commands.entries().map((entry) => this.renderRow(entry));
        this.list.replaceChildren(...this.rows.map((row) => row.element));
        this.filter(this.query);
        const focusId = this.focusAfterRender;
        this.focusAfterRender = null;
        this.rows.find((row) => row.entry.id === focusId)?.changeButton.focus();
    }

    cancelRecording(): void {
        this.stopRecording?.();
    }

    private renderRow(entry: CommandEntry): ShortcutRow {
        const shortcut = h("span", { className: `settings-shortcut-key${entry.shortcut === null ? " empty" : ""}`, text: entry.shortcut ?? "None" });
        const change = textButton("Change", `Record a new shortcut for ${entry.title}`, () => this.record(entry, shortcut, change));
        const remove = textButton("Remove", `Remove the shortcut of ${entry.title}`, () => this.store(entry.id, ""));
        const resetLabel = entry.defaultShortcut === null ? "Reset to no shortcut" : `Reset to ${entry.defaultShortcut}`;
        const reset = textButton("Reset", resetLabel, () => this.store(entry.id, null));
        // Every row keeps all three buttons in place, so they line up down the list.
        setAvailable(remove, entry.shortcut !== null);
        setAvailable(reset, entry.customized);
        const actions = h("div", { className: "settings-shortcut-actions" }, change, remove, reset);
        const element = h(
            "div",
            { className: `settings-shortcut-row${entry.customized ? " customized" : ""}` },
            h("div", { className: "settings-shortcut-name" }, h("span", { className: "settings-shortcut-category", text: entry.category }), h("span", { text: entry.title })),
            shortcut,
            actions,
        );
        return { entry, element, changeButton: change };
    }

    private record(entry: CommandEntry, shortcut: HTMLElement, button: HTMLButtonElement): void {
        this.cancelRecording();
        const previousText = shortcut.textContent;
        shortcut.textContent = "Press a shortcut, Esc to cancel";
        shortcut.classList.add("recording");
        button.disabled = true;
        // Capture phase on the window runs before the app's own shortcut handler and the dialog's Escape.
        const onKey = (event: KeyboardEvent): void => {
            event.preventDefault();
            event.stopPropagation();
            if (event.key === "Escape" && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
                stop();
                return;
            }
            const binding = keybindingFromEvent(event);
            if (binding === null) {
                return;
            }
            stop();
            void this.assign(entry, binding);
        };
        const onPointer = (): void => stop();
        const stop = (): void => {
            window.removeEventListener("keydown", onKey, true);
            window.removeEventListener("pointerdown", onPointer, true);
            shortcut.textContent = previousText;
            shortcut.classList.remove("recording");
            button.disabled = false;
            this.stopRecording = null;
        };
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("pointerdown", onPointer, true);
        this.stopRecording = stop;
    }

    private async assign(entry: CommandEntry, binding: Keybinding): Promise<void> {
        const conflicts = this.deps.commands.commandsUsing(binding, entry.id);
        const overrides = { ...this.deps.settings.get("keybindings") };
        if (conflicts.length > 0) {
            const names = conflicts.map((conflict) => `${conflict.category}: ${conflict.title}`).join(", ");
            const shortcut = formatKeybinding(binding, this.deps.isMac);
            const replace = await showChoice(
                `${shortcut} is already in use`,
                `It runs ${names}. Use it for ${entry.title} instead and remove it from the other command?`,
                [
                    { label: "Cancel", value: false },
                    { label: "Use it here", value: true, kind: "primary" },
                ],
                false,
            );
            if (!replace) {
                return;
            }
            for (const conflict of conflicts) {
                overrides[conflict.id] = "";
            }
        }
        overrides[entry.id] = serializeKeybinding(binding);
        this.focusAfterRender = entry.id;
        this.deps.settings.set("keybindings", withoutDefaults(overrides, this.deps.commands));
    }

    // Stores a shortcut for one command; null goes back to the default.
    private store(commandId: string, value: string | null): void {
        const overrides = { ...this.deps.settings.get("keybindings") };
        if (value === null) {
            delete overrides[commandId];
        } else {
            overrides[commandId] = value;
        }
        this.focusAfterRender = commandId;
        this.deps.settings.set("keybindings", withoutDefaults(overrides, this.deps.commands));
    }
}

// Drops overrides that only repeat the default, so the command counts as unchanged again.
function withoutDefaults(overrides: Record<string, string>, commands: CommandRegistry): Record<string, string> {
    const defaults = new Map(commands.entries().map((entry) => [entry.id, entry.defaultShortcut]));
    const kept: Record<string, string> = {};
    for (const [id, value] of Object.entries(overrides)) {
        const defaultShortcut = defaults.get(id);
        const sameAsDefault = defaultShortcut !== undefined && (value === "" ? defaultShortcut === null : commands.formatStored(value) === defaultShortcut);
        if (!sameAsDefault) {
            kept[id] = value;
        }
    }
    return kept;
}

function rowMatches(entry: CommandEntry, query: string): boolean {
    if (query === "") {
        return true;
    }
    const haystack = `${entry.category} ${entry.title} ${entry.shortcut ?? ""} ${entry.id}`.toLowerCase();
    return query
        .toLowerCase()
        .split(/\s+/)
        .every((word) => haystack.includes(word));
}

function setAvailable(button: HTMLButtonElement, available: boolean): void {
    button.classList.toggle("unavailable", !available);
    button.tabIndex = available ? 0 : -1;
    button.setAttribute("aria-hidden", String(!available));
}

function textButton(text: string, label: string, onClick: () => void): HTMLButtonElement {
    const button = h("button", { className: "settings-text-button", text, title: label, attrs: { type: "button", "aria-label": label } });
    button.addEventListener("click", onClick);
    return button;
}
