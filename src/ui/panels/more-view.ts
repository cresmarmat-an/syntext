import type { CommandRegistry } from "../../app/command-registry";
import { Emitter } from "../../core/emitter";
import { h } from "../dom";
import { icon, type IconName } from "../icons";
import type { WorkbenchView } from "../view";

interface MoreEntry {
    command: string;
    label: string;
    icon: IconName;
}

/*
    Everything the phone's bottom bar has no room for, as labelled rows that are easy to hit.
    Entries name commands, so a command this build lacks simply leaves its row out.
*/
const GROUPS: ReadonlyArray<{ label: string; entries: readonly MoreEntry[] }> = [
    {
        label: "Go",
        entries: [
            { command: "workbench.quickOpen", label: "Go to File", icon: "fileSearch" },
            { command: "edit.find", label: "Find and Replace in File", icon: "replace" },
            { command: "navigate.goToLine", label: "Go to Line", icon: "arrowRight" },
            { command: "navigate.goToSymbol", label: "Go to Symbol in File", icon: "symbolFunction" },
        ],
    },
    {
        label: "Views",
        entries: [
            { command: "view.showOutline", label: "Outline", icon: "outline" },
            { command: "view.toggleExtensions", label: "Extensions", icon: "extensions" },
            { command: "view.showOutput", label: "Output", icon: "output" },
        ],
    },
    {
        label: "File",
        entries: [
            { command: "file.newFile", label: "New File", icon: "filePlus" },
            { command: "file.save", label: "Save", icon: "save" },
            { command: "file.saveAll", label: "Save All", icon: "save" },
            { command: "file.openFolder", label: "Open Folder", icon: "folderOpen" },
            { command: "file.openRecentFolder", label: "Open Recent Folder", icon: "folder" },
            { command: "file.closeFolder", label: "Close Folder", icon: "folderClose" },
        ],
    },
    {
        label: "Editor",
        entries: [
            { command: "editor.toggleWordWrap", label: "Toggle Word Wrap", icon: "edit" },
            { command: "view.zoomIn", label: "Larger Text", icon: "zoomIn" },
            { command: "view.zoomOut", label: "Smaller Text", icon: "zoomOut" },
        ],
    },
    {
        label: "Syntext",
        entries: [
            { command: "preferences.openSettings", label: "Settings", icon: "settings" },
            { command: "preferences.colorTheme", label: "Color Theme", icon: "palette" },
            { command: "help.checkForUpdates", label: "Check for Updates", icon: "download" },
        ],
    },
];

export class MoreView implements WorkbenchView {
    readonly title = "More";
    readonly element: HTMLElement;
    readonly actions: readonly HTMLElement[] = [];
    // Fired just before a row's command runs, so the sheet can close first.
    readonly onWillRun = new Emitter<void>();

    constructor(private readonly commands: CommandRegistry) {
        this.element = h("div", { className: "more-view" });
    }

    focus(): void {
        this.element.querySelector<HTMLElement>(".more-row:not(:disabled)")?.focus({ preventScroll: true });
    }

    // Rows are built when shown: which commands exist and are enabled can change meanwhile.
    setVisible(visible: boolean): void {
        if (visible) {
            this.render();
        }
    }

    dispose(): void {
        this.onWillRun.clear();
    }

    private render(): void {
        const sections: HTMLElement[] = [];
        for (const group of GROUPS) {
            const rows = group.entries.filter((entry) => this.commands.has(entry.command)).map((entry) => this.renderRow(entry));
            if (rows.length > 0) {
                sections.push(h("section", { className: "more-group" }, h("div", { className: "more-group-label", text: group.label }), ...rows));
            }
        }
        this.element.replaceChildren(...sections);
    }

    private renderRow(entry: MoreEntry): HTMLButtonElement {
        const row = h("button", { className: "more-row", attrs: { type: "button" } }, icon(entry.icon), h("span", { className: "more-row-label", text: entry.label }));
        row.disabled = !this.commands.isEnabled(entry.command);
        row.addEventListener("click", () => {
            this.onWillRun.emit();
            this.commands.execute(entry.command);
        });
        return row;
    }
}
