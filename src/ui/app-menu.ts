import type { CommandRegistry } from "../app/command-registry";
import type { MenuItem } from "./context-menu";

// A menu entry that runs a command; the label defaults to the command's own title.
interface CommandEntry {
    command: string;
    label?: string;
}

type Entry = CommandEntry | "separator";

/*
    The app menu behind the title bar's menu button. Entries name commands, so they show the
    shortcuts set in Settings, and commands this platform lacks (a terminal in the browser
    preview, for example) simply leave their entry out.
*/
const MENUS: ReadonlyArray<{ label: string; entries: readonly Entry[] }> = [
    {
        label: "File",
        entries: [
            { command: "file.newFile" },
            { command: "file.openFile", label: "Open File..." },
            { command: "file.openFolder", label: "Open Folder..." },
            { command: "file.openRecentFolder", label: "Open Recent Folder..." },
            "separator",
            { command: "file.save" },
            { command: "file.saveAll" },
            "separator",
            { command: "editor.close" },
            { command: "editor.closeOthers" },
            { command: "editor.closeAll" },
            { command: "file.closeFolder" },
        ],
    },
    {
        label: "Edit",
        entries: [{ command: "edit.undo" }, { command: "edit.redo" }, "separator", { command: "edit.find" }, { command: "view.showSearch" }],
    },
    {
        label: "View",
        entries: [
            { command: "workbench.commandPalette", label: "Command Palette..." },
            "separator",
            { command: "view.showExplorer", label: "Explorer" },
            { command: "view.showSearch", label: "Search" },
            { command: "view.showOutline", label: "Outline" },
            { command: "view.toggleExtensions", label: "Extensions" },
            "separator",
            { command: "view.toggleTerminal", label: "Terminal" },
            { command: "view.showOutput", label: "Output" },
            "separator",
            { command: "view.toggleFiles" },
            { command: "view.togglePanel" },
            { command: "editor.split" },
            { command: "editor.splitDown" },
            { command: "view.resetLayout" },
            "separator",
            { command: "editor.toggleWordWrap" },
            { command: "view.zoomIn" },
            { command: "view.zoomOut" },
            { command: "view.resetZoom" },
        ],
    },
    {
        label: "Go",
        entries: [
            { command: "navigate.back" },
            { command: "navigate.forward" },
            "separator",
            { command: "workbench.quickOpen", label: "Go to File..." },
            { command: "navigate.goToSymbol", label: "Go to Symbol in File..." },
            { command: "navigate.goToLine", label: "Go to Line..." },
            { command: "navigate.goToDefinition" },
            "separator",
            { command: "editor.next" },
            { command: "editor.previous" },
        ],
    },
    {
        label: "Preferences",
        entries: [
            { command: "preferences.openSettings", label: "Settings" },
            { command: "preferences.keyboardShortcuts" },
            "separator",
            { command: "preferences.colorTheme" },
            { command: "preferences.iconTheme" },
        ],
    },
    {
        label: "Help",
        entries: [{ command: "workbench.commandPalette", label: "Show All Commands" }, { command: "help.checkForUpdates" }],
    },
];

export function appMenuItems(commands: CommandRegistry): MenuItem[] {
    return MENUS.map((menu) => ({ label: menu.label, items: menuEntries(commands, menu.entries) })).filter((menu) => menu.items.length > 0);
}

function menuEntries(commands: CommandRegistry, entries: readonly Entry[]): MenuItem[] {
    const items: MenuItem[] = [];
    for (const entry of entries) {
        if (entry === "separator") {
            // No separator at the top or twice in a row, which happens when commands are missing.
            if (items.length > 0 && items[items.length - 1] !== "separator") {
                items.push("separator");
            }
            continue;
        }
        const title = commands.titleOf(entry.command);
        if (title === null) {
            continue;
        }
        const shortcut = commands.shortcutFor(entry.command);
        items.push({ label: entry.label ?? title, ...(shortcut === null ? {} : { shortcut }), disabled: !commands.isEnabled(entry.command), run: () => commands.execute(entry.command) });
    }
    if (items[items.length - 1] === "separator") {
        items.pop();
    }
    return items;
}
