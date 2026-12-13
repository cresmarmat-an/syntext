import type { CommandRegistry } from "../app/command-registry";
import type { Disposable } from "../core/emitter";
import { h } from "./dom";

interface StartAction {
    command: string;
    label: string;
}

// The usual first steps in an empty editor, in the order people reach for them.
const START_ACTIONS: readonly StartAction[] = [
    { command: "workbench.quickOpen", label: "Go to File" },
    { command: "file.newFile", label: "New File" },
    { command: "file.openFile", label: "Open File" },
    { command: "view.showSearch", label: "Search in Files" },
    { command: "workbench.commandPalette", label: "Show All Commands" },
];

// Shortcut text such as "Ctrl+Shift+P" as one key cap per key.
export function shortcutKeys(shortcut: string): HTMLElement {
    return h("span", { className: "shortcut-keys" }, ...shortcut.split("+").map((key) => h("kbd", { text: key })));
}

/*
    Clickable start actions with their shortcuts, shown in an editor group with no open file.
    Commands this build does not have (Open File on phones) are left out. The list follows the
    registry, since the first editor group exists before the commands are registered.
*/
export class StartActions {
    readonly element = h("div", { className: "start-actions" });
    private readonly listener: Disposable;

    constructor(private readonly commands: CommandRegistry) {
        this.listener = commands.onDidChange.on(() => this.render());
        this.render();
    }

    dispose(): void {
        this.listener.dispose();
    }

    private render(): void {
        const rows = START_ACTIONS.filter((action) => this.commands.has(action.command)).map((action) => {
            const shortcut = this.commands.shortcutFor(action.command);
            const row = h("button", { className: "start-action", attrs: { type: "button" } }, h("span", { className: "start-action-label", text: action.label }), shortcut === null ? null : shortcutKeys(shortcut));
            row.addEventListener("click", () => this.commands.execute(action.command));
            return row;
        });
        this.element.replaceChildren(...rows);
    }
}
