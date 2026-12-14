import { DisposableStore } from "../core/emitter";
import { basename, pathSegments, relativePath } from "../core/paths";
import type { CommandRegistry } from "../app/command-registry";
import type { EditorArea } from "../editor/editor-area";
import type { WindowControls } from "../platform/backend";
import type { PanelKind, Shell } from "../shell/shell";
import type { WorkspaceService } from "../workspace/workspace-service";
import { h, iconButton } from "./dom";
import { icon, type IconName } from "./icons";

export interface TitlebarDependencies {
    commands: CommandRegistry;
    workspace: WorkspaceService;
    editors: EditorArea;
    window: WindowControls;
    shell: Shell;
    // Touch screens have no hover, so a long press shows the button's name through this instead.
    showHint: ((text: string) => void) | null;
}

// How long a touch must be held to show a button's name instead of pressing it.
const LONG_PRESS_MS = 500;

// Each toggle's icon pictures the panel it opens, so the bar reads without text labels.
const PANEL_TOGGLES: ReadonlyArray<{ kind: PanelKind; icon: IconName; label: string; command: string }> = [
    { kind: "files", icon: "files", label: "Files", command: "view.toggleFiles" },
    { kind: "terminal", icon: "terminal", label: "Terminal", command: "view.toggleTerminal" },
    { kind: "extensions", icon: "extensions", label: "Extensions", command: "view.toggleExtensions" },
];

/*
    The frameless window's title bar: quick actions on the left, the active file's path in the
    middle (the window drag area), panel toggles and window buttons on the right.
*/
export class Titlebar {
    readonly element: HTMLElement;
    private readonly breadcrumb = h("div", { className: "breadcrumb", attrs: { "data-tauri-drag-region": "" } });
    private readonly toggles = new Map<PanelKind, HTMLButtonElement>();
    private readonly maximizeButton: HTMLButtonElement | null;
    private readonly disposables = new DisposableStore();

    constructor(private readonly deps: TitlebarDependencies) {
        const run = (command: string) => () => deps.commands.execute(command);
        const actions: Array<{ button: HTMLButtonElement; label: string; command: string }> = [];
        const action = (iconName: IconName, label: string, command: string): HTMLButtonElement => {
            const button = iconButton({ icon: icon(iconName), label, onClick: run(command) });
            if (deps.showHint !== null) {
                addLongPressHint(button, deps.showHint);
            }
            actions.push({ button, label, command });
            return button;
        };
        // Tooltips name the shortcut, so they follow shortcuts changed in Settings.
        const updateTooltips = (): void => {
            for (const { button, label, command } of actions) {
                const shortcut = deps.commands.shortcutFor(command);
                const text = shortcut === null ? label : `${label} (${shortcut})`;
                button.title = text;
                button.setAttribute("aria-label", text);
            }
        };

        const back = action("arrowLeft", "Go Back", "navigate.back");
        const forward = action("arrowRight", "Go Forward", "navigate.forward");
        // Phones hide history buttons to keep the bar uncrowded; the commands stay in the palette.
        back.classList.add("history-button");
        forward.classList.add("history-button");
        const left = h(
            "div",
            { className: "titlebar-section left" },
            action("commandPalette", "Command Palette", "workbench.commandPalette"),
            action("folderOpen", "Open Folder", "file.openFolder"),
            action("fileSearch", "Go to File", "workbench.quickOpen"),
            back,
            forward,
        );

        const right = h("div", { className: "titlebar-section right" });
        for (const toggle of PANEL_TOGGLES.filter((candidate) => deps.shell.availablePanels.includes(candidate.kind))) {
            const button = action(toggle.icon, `${toggle.label} panel`, toggle.command);
            button.classList.add("toggle");
            this.toggles.set(toggle.kind, button);
            right.append(button);
        }
        const settingsButton = action("settings", "Settings", "preferences.openSettings");
        settingsButton.classList.add("settings-button");
        right.append(settingsButton);
        updateTooltips();
        this.disposables.add(deps.commands.onDidChange.on(updateTooltips));

        this.maximizeButton = null;
        if (deps.window.available) {
            const windowControls = h("div", { className: "window-controls" });
            const maximize = iconButton({ icon: icon("windowMaximize"), label: "Maximize", className: "window-button", onClick: () => void deps.window.toggleMaximize() });
            windowControls.append(
                iconButton({ icon: icon("windowMinimize"), label: "Minimize", className: "window-button", onClick: () => void deps.window.minimize() }),
                maximize,
                iconButton({ icon: icon("close"), label: "Close", className: "window-button close", onClick: () => void deps.window.close() }),
            );
            right.append(h("div", { className: "titlebar-divider" }), windowControls);
            this.maximizeButton = maximize;
            deps.window.onResized(() => void this.updateMaximized());
            void this.updateMaximized();
        }

        this.element = h("header", { className: "titlebar", attrs: { "data-tauri-drag-region": "" } }, left, h("div", { className: "titlebar-center", attrs: { "data-tauri-drag-region": "" } }, this.breadcrumb), right);

        this.disposables.add(deps.editors.onDidChangeActiveEditor.on(() => this.renderBreadcrumb()));
        this.disposables.add(
            deps.workspace.onDidChangeRoot.on(() => {
                this.renderBreadcrumb();
                this.updateToggles();
            }),
        );
        this.disposables.add(deps.shell.onDidChangePanels.on(() => this.updateToggles()));
        this.renderBreadcrumb();
        this.updateToggles();
    }

    dispose(): void {
        this.disposables.dispose();
    }

    private renderBreadcrumb(): void {
        const root = this.deps.workspace.root;
        const active = this.deps.editors.activeEditor?.session.path ?? null;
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

    private updateToggles(): void {
        for (const [kind, button] of this.toggles) {
            // With no folder open the welcome screen covers the panels, so none reads as on.
            const visible = this.deps.workspace.root !== null && this.deps.shell.isPanelVisible(kind);
            button.classList.toggle("active", visible);
            button.setAttribute("aria-pressed", String(visible));
        }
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
