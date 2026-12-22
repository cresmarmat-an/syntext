import { DisposableStore } from "../core/emitter";
import { basename, dirname } from "../core/paths";
import type { CommandRegistry } from "../app/command-registry";
import type { Settings } from "../app/settings";
import { h, iconButton } from "./dom";
import { icon } from "./icons";
import { logoMark } from "./logo";
import { shortcutKeys } from "./start-actions";

export interface WelcomeDependencies {
    settings: Settings;
    commands: CommandRegistry;
    openFolder: (path: string) => Promise<void>;
    // Phones also offer the app's own Syntext folder, which needs no storage permission.
    mobile: boolean;
}

interface WelcomeAction {
    command: string;
    label: string;
}

/*
    The screen shown before a folder is open, laid out like an empty editor: the logo, a short
    list of ways to start with their keys on the right, and the recent folders under it in the
    same plain rows. Phones have no file picker, so they offer the app's own folder instead.
*/
export class WelcomeView {
    readonly element: HTMLElement;
    private readonly recentList = h("div", { className: "welcome-list" });
    private readonly recentSection: HTMLElement;
    private readonly disposables = new DisposableStore();

    constructor(private readonly deps: WelcomeDependencies) {
        const actions: WelcomeAction[] = [
            { command: "file.openFolder", label: "Open Folder" },
            deps.mobile ? { command: "file.openDefaultFolder", label: "Open Syntext Folder" } : { command: "file.openFile", label: "Open File" },
            { command: "file.newFile", label: "New File" },
            { command: "workbench.commandPalette", label: "Show All Commands" },
        ];
        const actionList = h("div", { className: "welcome-list" }, ...actions.filter((action) => deps.commands.has(action.command)).map((action) => this.renderAction(action)));

        this.recentSection = h("div", { className: "welcome-recent" }, h("div", { className: "welcome-section-title", text: "Recent folders" }), this.recentList);
        this.element = h("div", { className: "welcome" }, h("div", { className: "welcome-body" }, h("div", { className: "welcome-logo" }, logoMark()), actionList, this.recentSection));

        this.disposables.add(
            deps.settings.onDidChange.on((key) => {
                if (key === "recentFolders") {
                    this.renderRecent();
                }
            }),
        );
        this.renderRecent();
    }

    dispose(): void {
        this.disposables.dispose();
    }

    private renderAction(action: WelcomeAction): HTMLElement {
        // Phones have no keyboard shortcuts to show.
        const shortcut = this.deps.mobile ? null : this.deps.commands.shortcutFor(action.command);
        const row = h("button", { className: "welcome-row", attrs: { type: "button" } }, h("span", { className: "welcome-row-label", text: action.label }), shortcut === null ? null : shortcutKeys(shortcut));
        row.addEventListener("click", () => this.deps.commands.execute(action.command));
        return row;
    }

    private renderRecent(): void {
        const folders = this.deps.settings.get("recentFolders");
        this.recentSection.hidden = folders.length === 0;
        this.recentList.replaceChildren(...folders.map((folder) => this.renderFolder(folder)));
    }

    private renderFolder(folder: string): HTMLElement {
        const row = h(
            "button",
            { className: "welcome-row welcome-recent-row", title: folder, attrs: { type: "button" } },
            h("span", { className: "welcome-row-label", text: basename(folder) }),
            // The path is cut from the left when long; the marks keep its slashes in place in that layout.
            h("span", { className: "welcome-recent-path", text: `\u202A${dirname(folder)}\u202C` }),
            iconButton({ icon: icon("close"), label: "Remove from recent folders", className: "welcome-recent-remove", onClick: () => this.deps.settings.removeRecentFolder(folder) }),
        );
        row.addEventListener("click", () => void this.deps.openFolder(folder));
        return row;
    }
}
