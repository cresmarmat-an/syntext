import type { CommandRegistry } from "../app/command-registry";
import type { Settings } from "../app/settings";
import { DisposableStore, Emitter } from "../core/emitter";
import { basename } from "../core/paths";
import type { EditorArea } from "../editor/editor-area";
import { ActivityBar, type ActivityItem } from "../ui/activity-bar";
import { BottomPanel } from "../ui/bottom-panel";
import { h } from "../ui/dom";
import type { ExplorerView } from "../ui/panels/explorer-view";
import type { ExtensionsPanel } from "../ui/panels/extensions-panel";
import type { OutlineView } from "../ui/panels/outline-view";
import type { OutputView } from "../ui/panels/output-view";
import type { SearchView } from "../ui/panels/search-view";
import type { TerminalPanel } from "../ui/panels/terminal-panel";
import { createSash } from "../ui/sash";
import { PaneStack, ViewContainer } from "../ui/side-bar";
import type { WorkbenchView } from "../ui/view";
import type { WorkspaceService } from "../workspace/workspace-service";
import { EditorDock } from "./editor-dock";
import { DEFAULT_LAYOUT_STATE, PANEL_HEIGHT, SIDE_BAR_WIDTH, clampSize, parseLayoutState, type WorkbenchLayoutState } from "./layout-state";
import type { PanelViewId, Shell, SideViewId } from "./shell";

export interface DesktopShellDependencies {
    editors: EditorArea;
    settings: Settings;
    workspace: WorkspaceService;
    commands: CommandRegistry;
    explorer: ExplorerView;
    search: SearchView;
    outline: OutlineView;
    extensions: ExtensionsPanel;
    // Null where no shell can be started (the browser preview).
    terminal: TerminalPanel | null;
    output: OutputView;
    reportError: (message: string, error: unknown) => void;
}

// The side bar shows one of these; Outline is a section inside the Explorer.
type SideContainerId = Exclude<SideViewId, "outline">;

const ACTIVITY_ITEMS: readonly ActivityItem[] = [
    { view: "explorer", icon: "files", label: "Explorer", command: "view.showExplorer" },
    { view: "search", icon: "search", label: "Search", command: "view.showSearch" },
    { view: "extensions", icon: "extensions", label: "Extensions", command: "view.toggleExtensions" },
];

// Room the editors keep when the side bar or the panel is dragged larger.
const MIN_EDITOR_WIDTH_PX = 240;
const MIN_EDITOR_HEIGHT_PX = 90;

function containerOf(view: SideViewId): SideContainerId {
    return view === "outline" ? "explorer" : view;
}

/*
    The desktop workbench: a strip of view icons, a side bar with the chosen view, the editor
    groups, and a panel under them for the terminal and the output log. The side bar and the
    panel can be resized, hidden and shown, and the layout is kept between launches.
*/
export class DesktopShell implements Shell {
    readonly element: HTMLElement;
    readonly onDidChangeLayout = new Emitter<void>();
    readonly panelViews: readonly PanelViewId[];
    readonly canSplitEditor = true;

    private readonly state: WorkbenchLayoutState;
    private readonly activityBar: ActivityBar;
    private readonly sideBar: ViewContainer<SideContainerId>;
    private readonly explorerStack: PaneStack;
    private readonly panel: BottomPanel<PanelViewId>;
    private readonly editorDock: EditorDock;
    private readonly editorArea = h("div", { className: "editor-area" });
    private readonly sideBarHost = h("aside", { className: "side-bar-host" });
    private readonly panelHost = h("div", { className: "panel-host" });
    private readonly sideSash: HTMLElement;
    private readonly panelSash: HTMLElement;
    private readonly disposables = new DisposableStore();
    private welcome: HTMLElement | null = null;

    constructor(private readonly deps: DesktopShellDependencies) {
        this.panelViews = deps.terminal === null ? ["output"] : ["terminal", "output"];
        this.state = parseLayoutState(deps.settings.get("workbenchLayout"), this.panelViews);

        this.explorerStack = new PaneStack("Explorer", [
            { view: deps.explorer, title: () => this.folderTitle(), expanded: true },
            {
                view: deps.outline,
                title: () => "Outline",
                expanded: this.state.outlineExpanded,
                onDidToggle: (expanded) => {
                    this.state.outlineExpanded = expanded;
                    this.save();
                },
            },
        ]);
        this.sideBar = new ViewContainer<SideContainerId>(
            "side-bar",
            new Map<SideContainerId, WorkbenchView>([
                ["explorer", this.explorerStack],
                ["search", deps.search],
                ["extensions", deps.extensions],
            ]),
        );
        this.sideBarHost.append(this.sideBar.element);

        const panelViews = new Map<PanelViewId, WorkbenchView>();
        if (deps.terminal !== null) {
            panelViews.set("terminal", deps.terminal);
            this.disposables.add(deps.terminal.onDidCloseLast.on(() => this.hideClosedTerminal()));
        }
        panelViews.set("output", deps.output);
        this.panel = new BottomPanel<PanelViewId>({
            views: panelViews,
            onDidPick: (view) => this.showPanelView(view, true),
            onDidToggleMaximized: () => this.setPanelMaximized(!this.state.panelMaximized),
            onDidClose: () => this.setPanelVisible(false),
        });
        this.panelHost.append(this.panel.element);

        this.activityBar = new ActivityBar({ items: ACTIVITY_ITEMS, commands: deps.commands, onDidPick: (view) => this.toggleSideView(view) });
        this.editorDock = new EditorDock({ editors: deps.editors });
        this.editorArea.append(this.editorDock.element);

        this.sideSash = createSash({
            orientation: "vertical",
            currentSize: () => this.state.sideBarWidth,
            resize: (size) => this.resizeSideBar(size),
            growDirection: () => (this.sideBarOnRight() ? -1 : 1),
            onDidEnd: () => this.save(),
            onDidReset: () => {
                this.resizeSideBar(SIDE_BAR_WIDTH.default);
                this.save();
            },
        });
        this.panelSash = createSash({
            orientation: "horizontal",
            currentSize: () => this.state.panelHeight,
            resize: (size) => this.resizePanel(size),
            growDirection: () => -1,
            onDidEnd: () => this.save(),
            onDidReset: () => {
                this.resizePanel(PANEL_HEIGHT.default);
                this.save();
            },
        });

        const mainColumn = h("div", { className: "main-column" }, this.editorArea, this.panelSash, this.panelHost);
        this.element = h("div", { className: "desktop-workbench" }, this.activityBar.element, this.sideBarHost, this.sideSash, mainColumn);

        this.disposables.add(deps.workspace.onDidChangeRoot.on(() => this.explorerStack.refresh()));
        this.disposables.add(
            deps.settings.onDidChange.on((key) => {
                if (key === "sideBarPosition") {
                    this.applySideBarPosition();
                }
            }),
        );
        this.applySideBarPosition();
        this.sideBar.show(containerOf(this.state.sideView));
        this.panel.show(this.state.panelView);
        this.applyLayout();
    }

    dispose(): void {
        this.disposables.dispose();
        this.activityBar.dispose();
        this.editorDock.dispose();
    }

    get visibleSideView(): SideViewId | null {
        return this.state.sideBarVisible ? this.sideBar.shown : null;
    }

    get visiblePanelView(): PanelViewId | null {
        return this.state.panelVisible ? this.panel.shown : null;
    }

    showSideView(view: SideViewId, focus: boolean): void {
        const container = containerOf(view);
        this.state.sideView = container;
        this.sideBar.show(container);
        if (view === "outline") {
            this.explorerStack.expand(this.deps.outline);
        }
        this.setSideBarVisible(true);
        if (!focus) {
            return;
        }
        if (view === "outline") {
            this.deps.outline.focus();
        } else {
            this.sideBar.focus();
        }
    }

    // Picking the view that is already open closes the side bar, as the icon strip does.
    toggleSideView(view: SideViewId): void {
        if (this.state.sideBarVisible && this.sideBar.shown === containerOf(view)) {
            this.setSideBarVisible(false);
            return;
        }
        this.showSideView(view, true);
    }

    toggleSideBar(): void {
        this.setSideBarVisible(!this.state.sideBarVisible);
    }

    showPanelView(view: PanelViewId, focus: boolean): void {
        if (!this.panelViews.includes(view)) {
            return;
        }
        this.state.panelView = view;
        this.panel.show(view);
        this.setPanelVisible(true);
        if (focus) {
            this.panel.focus();
        }
    }

    togglePanelView(view: PanelViewId): void {
        if (this.state.panelVisible && this.panel.shown === view) {
            this.setPanelVisible(false);
            return;
        }
        this.showPanelView(view, true);
    }

    togglePanel(): void {
        if (this.state.panelVisible) {
            this.setPanelVisible(false);
        } else {
            this.showPanelView(this.state.panelView, true);
        }
    }

    // On the desktop the welcome page fills the editor area, so the side bar stays usable.
    setWelcome(element: HTMLElement, visible: boolean): void {
        if (this.welcome !== element) {
            this.welcome?.remove();
            this.welcome = element;
            this.editorArea.append(element);
        }
        element.hidden = !visible;
        this.editorArea.classList.toggle("showing-welcome", visible);
    }

    resetLayout(): void {
        Object.assign(this.state, { ...DEFAULT_LAYOUT_STATE, panelView: this.panelViews[0] ?? DEFAULT_LAYOUT_STATE.panelView });
        this.sideBar.show(containerOf(this.state.sideView));
        this.panel.show(this.state.panelView);
        this.editorDock.reset();
        this.applyLayout();
        this.save();
    }

    private folderTitle(): string {
        const root = this.deps.workspace.root;
        return root === null ? "No Folder Opened" : basename(root);
    }

    private sideBarOnRight(): boolean {
        return this.deps.settings.get("sideBarPosition") === "right";
    }

    private applySideBarPosition(): void {
        this.element.classList.toggle("side-bar-right", this.sideBarOnRight());
    }

    private setSideBarVisible(visible: boolean): void {
        // Hiding the view that has the keyboard would strand it, so the editor takes it.
        if (!visible && this.sideBarHost.contains(document.activeElement)) {
            this.deps.editors.activeGroup?.focus();
        }
        const changed = this.state.sideBarVisible !== visible;
        this.state.sideBarVisible = visible;
        this.applyLayout();
        if (changed) {
            this.save();
        }
    }

    private setPanelVisible(visible: boolean): void {
        if (!visible && this.panelHost.contains(document.activeElement)) {
            this.deps.editors.activeGroup?.focus();
        }
        const changed = this.state.panelVisible !== visible;
        this.state.panelVisible = visible;
        if (!visible) {
            this.state.panelMaximized = false;
        }
        this.applyLayout();
        if (changed) {
            this.save();
        }
    }

    private setPanelMaximized(maximized: boolean): void {
        this.state.panelMaximized = maximized && this.state.panelVisible;
        this.applyLayout();
        this.save();
    }

    // Closing the last shell closes the panel too, when the terminal is what it shows.
    private hideClosedTerminal(): void {
        if (this.state.panelVisible && this.panel.shown === "terminal") {
            this.setPanelVisible(false);
        }
    }

    private resizeSideBar(size: number): number {
        const room = this.element.clientWidth - this.activityBar.element.offsetWidth - MIN_EDITOR_WIDTH_PX;
        const width = clampSize(size, { min: SIDE_BAR_WIDTH.min, max: Math.max(SIDE_BAR_WIDTH.min, Math.min(SIDE_BAR_WIDTH.max, room)) });
        this.state.sideBarWidth = width;
        this.sideBarHost.style.width = `${width}px`;
        return width;
    }

    private resizePanel(size: number): number {
        const column = this.panelHost.parentElement;
        const room = column === null ? PANEL_HEIGHT.max : column.clientHeight - MIN_EDITOR_HEIGHT_PX;
        const height = clampSize(size, { min: PANEL_HEIGHT.min, max: Math.max(PANEL_HEIGHT.min, Math.min(PANEL_HEIGHT.max, room)) });
        this.state.panelHeight = height;
        this.panelHost.style.height = `${height}px`;
        return height;
    }

    private applyLayout(): void {
        const { sideBarVisible, panelVisible, panelMaximized } = this.state;
        this.sideBarHost.hidden = !sideBarVisible;
        this.sideSash.hidden = !sideBarVisible;
        this.sideBarHost.style.width = `${this.state.sideBarWidth}px`;
        this.panelHost.hidden = !panelVisible;
        this.panelSash.hidden = !panelVisible || panelMaximized;
        this.panelHost.style.height = `${this.state.panelHeight}px`;
        this.panelHost.classList.toggle("maximized", panelMaximized);
        this.editorArea.hidden = panelMaximized;
        this.panel.setMaximized(panelMaximized);
        this.activityBar.setActive(sideBarVisible ? this.sideBar.shown : null);
        this.sideBar.setVisible(sideBarVisible);
        this.panel.setVisible(panelVisible);
        this.onDidChangeLayout.emit();
    }

    private save(): void {
        this.deps.settings.set("workbenchLayout", { ...this.state });
    }
}
