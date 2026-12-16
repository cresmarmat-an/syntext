import { DisposableStore } from "../core/emitter";
import { basename, pathSegments, relativePath } from "../core/paths";
import type { Emitter } from "../core/emitter";
import type { CommandRegistry } from "../app/command-registry";
import type { EditorArea } from "../editor/editor-area";
import type { WindowControls } from "../platform/backend";
import type { WorkspaceService } from "../workspace/workspace-service";
import { appMenuItems } from "./app-menu";
import { showContextMenu } from "./context-menu";
import { h, iconButton } from "./dom";
import { icon, type IconName } from "./icons";

// A newer release that can be installed, shown as a button beside the window buttons.
export interface UpdateNotice {
    readonly availableVersion: string | null;
    readonly onDidChangeAvailable: Emitter<void>;
    showAvailable(): Promise<void>;
}

export interface TitlebarDependencies {
    commands: CommandRegistry;
    workspace: WorkspaceService;
    editors: EditorArea;
    window: WindowControls;
    updates: UpdateNotice;
    // Phones get a smaller bar: the open file in a Go to File box and Settings; views are in the bottom bar.
    mobile: boolean;
    // Touch screens have no hover, so a long press shows the button's name through this instead.
    showHint: ((text: string) => void) | null;
}

// How long a touch must be held to show a button's name instead of pressing it.
const LONG_PRESS_MS = 500;

interface TitleAction {
    button: HTMLButtonElement;
    label: string;
    command: string;
}

/*
    The frameless window's title bar. On the desktop: the app menu and history buttons on the
    left, the open folder's name in the middle (a button for Go to File), and the window
    buttons on the right, with an install button before them while an update is waiting.
    Every button is an icon; its name is in the tooltip.
*/
export class Titlebar {
    readonly element: HTMLElement;
    private readonly actions: TitleAction[] = [];
    private readonly commandCenterLabel = h("span", { className: "command-center-label" });
    private readonly breadcrumb = h("div", { className: "breadcrumb", attrs: { "data-tauri-drag-region": "" } });
    private readonly updateButton: HTMLButtonElement;
    private readonly maximizeButton: HTMLButtonElement | null = null;
    private readonly disposables = new DisposableStore();

    constructor(private readonly deps: TitlebarDependencies) {
        const left = h("div", { className: "titlebar-section left" });
        const right = h("div", { className: "titlebar-section right" });
        const center = h("div", { className: "titlebar-center", attrs: { "data-tauri-drag-region": "" } });
        this.updateButton = iconButton({ icon: icon("download"), label: "Install Update", className: "update-button", onClick: () => void deps.updates.showAvailable() });
        if (deps.showHint !== null) {
            addLongPressHint(this.updateButton, deps.showHint);
        }

        if (deps.mobile) {
            center.append(this.locationButton());
            right.append(this.updateButton, this.action("settings", "Settings", "preferences.openSettings"));
        } else {
            const menuButton = iconButton({ icon: icon("menu"), label: "Application Menu", onClick: () => this.openAppMenu(menuButton) });
            left.append(menuButton, this.action("arrowLeft", "Go Back", "navigate.back"), this.action("arrowRight", "Go Forward", "navigate.forward"));
            center.append(this.commandCenter());
            right.append(this.updateButton);
        }

        if (deps.window.available) {
            const maximize = iconButton({ icon: icon("windowMaximize"), label: "Maximize", className: "window-button", onClick: () => void deps.window.toggleMaximize() });
            const windowControls = h(
                "div",
                { className: "window-controls" },
                iconButton({ icon: icon("windowMinimize"), label: "Minimize", className: "window-button", onClick: () => void deps.window.minimize() }),
                maximize,
                iconButton({ icon: icon("close"), label: "Close", className: "window-button close", onClick: () => void deps.window.close() }),
            );
            right.append(windowControls);
            this.maximizeButton = maximize;
            deps.window.onResized(() => void this.updateMaximized());
            void this.updateMaximized();
        }

        this.element = h("header", { className: "titlebar", attrs: { "data-tauri-drag-region": "" } }, left, center, right);

        this.updateTooltips();
        this.disposables.add(deps.commands.onDidChange.on(() => this.updateTooltips()));
        this.disposables.add(deps.editors.onDidChangeActiveEditor.on(() => this.renderBreadcrumb()));
        this.disposables.add(
            deps.workspace.onDidChangeRoot.on(() => {
                this.renderBreadcrumb();
                this.renderCommandCenter();
            }),
        );
        this.disposables.add(deps.updates.onDidChangeAvailable.on(() => this.renderUpdateButton()));
        this.renderBreadcrumb();
        this.renderCommandCenter();
        this.renderUpdateButton();
    }

    dispose(): void {
        this.disposables.dispose();
    }

    private action(iconName: IconName, label: string, command: string): HTMLButtonElement {
        const button = iconButton({ icon: icon(iconName), label, onClick: () => this.deps.commands.execute(command) });
        if (this.deps.showHint !== null) {
            addLongPressHint(button, this.deps.showHint);
        }
        this.actions.push({ button, label, command });
        return button;
    }

    // Tooltips name the shortcut, so they follow shortcuts changed in Settings.
    private updateTooltips(): void {
        for (const { button, label, command } of this.actions) {
            const shortcut = this.deps.commands.shortcutFor(command);
            const text = shortcut === null ? label : `${label} (${shortcut})`;
            button.title = text;
            button.setAttribute("aria-label", text);
        }
    }

    private openAppMenu(anchor: HTMLElement): void {
        const bounds = anchor.getBoundingClientRect();
        anchor.classList.add("active");
        showContextMenu(appMenuItems(this.deps.commands), bounds.left, bounds.bottom + 2, () => anchor.classList.remove("active"));
    }

    // The middle of the bar: the open folder's name, and a click away from any file in it.
    private commandCenter(): HTMLElement {
        const button = h("button", { className: "command-center", attrs: { type: "button" } }, icon("search", "icon command-center-icon"), this.commandCenterLabel);
        button.addEventListener("click", () => this.deps.commands.execute("workbench.quickOpen"));
        this.actions.push({ button, label: "Go to File", command: "workbench.quickOpen" });
        return button;
    }

    // Phones: where you are (folder and file) in a search box that opens Go to File.
    private locationButton(): HTMLElement {
        const button = h("button", { className: "command-center mobile-location", attrs: { type: "button" } }, icon("search", "icon command-center-icon"), this.breadcrumb);
        button.addEventListener("click", () => this.deps.commands.execute("workbench.quickOpen"));
        this.actions.push({ button, label: "Go to File", command: "workbench.quickOpen" });
        return button;
    }

    private renderCommandCenter(): void {
        const root = this.deps.workspace.root;
        this.commandCenterLabel.textContent = root === null ? "Syntext" : basename(root);
    }

    private renderBreadcrumb(): void {
        if (!this.deps.mobile) {
            return;
        }
        const root = this.deps.workspace.root;
        const active = this.deps.editors.activePath;
        const segments: string[] = [];
        if (root !== null) {
            segments.push(basename(root));
        }
        if (active !== null) {
            segments.push(...pathSegments(root === null ? active : relativePath(root, active)));
        }
        if (segments.length === 0) {
            segments.push("Syntext");
        }
        const parts: Node[] = [];
        segments.forEach((segment, index) => {
            if (index > 0) {
                parts.push(icon("chevronRight", "icon breadcrumb-separator"));
            }
            const isLast = index === segments.length - 1;
            parts.push(h("span", { className: `breadcrumb-segment${isLast ? " current" : ""}`, text: segment, attrs: { "data-tauri-drag-region": "" } }));
        });
        this.breadcrumb.replaceChildren(...parts);
        this.breadcrumb.title = active ?? root ?? "";
    }

    private renderUpdateButton(): void {
        const version = this.deps.updates.availableVersion;
        this.updateButton.hidden = version === null;
        const label = version === null ? "Install Update" : `Install Syntext ${version}`;
        this.updateButton.title = label;
        this.updateButton.setAttribute("aria-label", label);
    }

    private async updateMaximized(): Promise<void> {
        if (this.maximizeButton === null) {
            return;
        }
        const maximized = await this.deps.window.isMaximized().catch(() => false);
        this.maximizeButton.replaceChildren(icon(maximized ? "windowRestore" : "windowMaximize"));
        const label = maximized ? "Restore" : "Maximize";
        this.maximizeButton.title = label;
        this.maximizeButton.setAttribute("aria-label", label);
        document.documentElement.classList.toggle("window-maximized", maximized);
    }
}

/*
    Holding a button on a touch screen shows its name. The press that showed the name does not
    also run the button.
*/
function addLongPressHint(button: HTMLButtonElement, showHint: (text: string) => void): void {
    let timer: number | undefined;
    let hintShown = false;
    const cancel = (): void => {
        window.clearTimeout(timer);
        timer = undefined;
    };
    button.addEventListener("pointerdown", (event) => {
        if (event.pointerType !== "touch") {
            return;
        }
        hintShown = false;
        cancel();
        timer = window.setTimeout(() => {
            hintShown = true;
            showHint(button.title);
        }, LONG_PRESS_MS);
    });
    for (const type of ["pointerup", "pointercancel", "pointerleave"] as const) {
        button.addEventListener(type, cancel);
    }
    button.addEventListener(
        "click",
        (event) => {
            if (hintShown) {
                hintShown = false;
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        },
        { capture: true },
    );
    // Android would otherwise open the system's text selection menu on a held button.
    button.addEventListener("contextmenu", (event) => event.preventDefault());
}
