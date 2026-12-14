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

/*
    The card shown before a folder is open: the logo, an Open Folder button and recent folders,
    centered over the dotted backdrop.
*/
export class WelcomeView {
    readonly element: HTMLElement;
    private readonly recentList = h("div", { className: "welcome-recent-list" });
    private readonly recentSection: HTMLElement;
    private readonly disposables = new DisposableStore();

    constructor(private readonly deps: WelcomeDependencies) {
        const primary = h("button", { className: "primary-button", attrs: { type: "button" } }, icon("folderOpen"), h("span", { text: "Open Folder" }));
        primary.addEventListener("click", () => deps.commands.execute("file.openFolder"));
        const shortcut = deps.commands.shortcutFor("file.openFolder");
        // A single file opens together with its folder; phones have no file picker but have their own folder.
        const secondary = deps.mobile
            ? chipButton("folder", "Open Syntext Folder", () => deps.commands.execute("file.openDefaultFolder"))
            : deps.commands.has("file.openFile")
              ? chipButton("file", "Open File", () => deps.commands.execute("file.openFile"))
              : null;

        this.recentSection = h("div", { className: "welcome-recent" }, h("div", { className: "welcome-section-title", text: "Recent folders" }), this.recentList);
        const card = h(
            "div",
            { className: "welcome-card" },
            h("div", { className: "welcome-logo" }, logoMark()),
            h("h1", { className: "welcome-title", text: "Syntext" }),
            h("p", { className: "welcome-subtitle", text: deps.mobile ? "Open a folder on this device, or keep files in the Syntext folder." : secondary === null ? "Open a folder to start editing." : "Open a folder or a file to start editing." }),
            h("div", { className: "welcome-actions" }, primary, shortcut === null || deps.mobile ? null : shortcutKeys(shortcut)),
            secondary,
            this.recentSection,
        );
        this.element = h("div", { className: "welcome" }, card);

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

    private renderRecent(): void {
        const folders = this.deps.settings.get("recentFolders");
        this.recentSection.hidden = folders.length === 0;
        this.recentList.replaceChildren(...folders.map((folder) => this.renderFolder(folder)));
    }

    private renderFolder(folder: string): HTMLElement {
        const row = h(
            "button",
            { className: "welcome-recent-row", title: folder, attrs: { type: "button" } },
            icon("folder"),
            h("span", { className: "welcome-recent-name", text: basename(folder) }),
            h("span", { className: "welcome-recent-path", text: dirname(folder) }),
            iconButton({ icon: icon("close"), label: "Remove from recent folders", className: "welcome-recent-remove", onClick: () => this.deps.settings.removeRecentFolder(folder) }),
        );
        row.addEventListener("click", () => void this.deps.openFolder(folder));
        return row;
    }
}

function chipButton(iconName: "file" | "folder", label: string, onClick: () => void): HTMLButtonElement {
    const button = h("button", { className: "chip-button welcome-open-file", attrs: { type: "button" } }, icon(iconName), h("span", { text: label }));
    button.addEventListener("click", onClick);
    return button;
}
