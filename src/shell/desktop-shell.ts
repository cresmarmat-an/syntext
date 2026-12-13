import type { AddPanelPositionOptions, DockviewApi, DockviewGroupPanel, IContentRenderer, IDockviewPanel, IHeaderActionsRenderer, ITabRenderer, Position, SerializedDockview } from "dockview-core";
import { createDockview, themeAbyssSpaced } from "dockview-core/dist/dockview-core.js";
import { DisposableStore, Emitter, toDisposable } from "../core/emitter";
import type { Settings } from "../app/settings";
import type { EditorArea, SplitDirection } from "../editor/editor-area";
import type { EditorGroup } from "../editor/editor-group";
import { h, iconButton } from "../ui/dom";
import { currentAppDrag, endAppDrag, type AppDrag } from "../ui/drag-state";
import { icon, type IconName } from "../ui/icons";
import type { ExtensionsPanel } from "../ui/panels/extensions-panel";
import type { FilesPanel, FilesTab } from "../ui/panels/files-panel";
import type { TerminalPanel } from "../ui/panels/terminal-panel";
import { layoutForRestore } from "./dock-layout";
import type { PanelKind, Shell } from "./shell";

export interface DesktopShellDependencies {
    editors: EditorArea;
    settings: Settings;
    files: FilesPanel;
    // Null where no shell can be started (the browser preview).
    terminal: TerminalPanel | null;
    extensions: ExtensionsPanel;
    reportError: (message: string, error: unknown) => void;
}

interface PanelInfo {
    title: string;
    icon: IconName;
    // Where the panel goes when it is shown again, relative to the editors.
    dockDirection: "left" | "right" | "below";
}

const PANELS: Readonly<Record<PanelKind, PanelInfo>> = {
    files: { title: "Files", icon: "files", dockDirection: "left" },
    terminal: { title: "Terminal", icon: "terminal", dockDirection: "below" },
    extensions: { title: "Extensions", icon: "extensions", dockDirection: "right" },
};

const EDITOR_COMPONENT = "editor";
const EDITOR_TITLE = "Editor";
const TAB_COMPONENT = "syntext-tab";
const DOCK_GAP_PX = 8;
const SIDE_PANEL_WIDTH_PX = 300;
const TERMINAL_HEIGHT_PX = 240;
const LAYOUT_SAVE_DELAY_MS = 500;

function isPanelKind(id: string): id is PanelKind {
    return Object.hasOwn(PANELS, id);
}

const DIRECTION_OF_EDGE: Readonly<Record<Exclude<Position, "center">, SplitDirection>> = {
    top: "above",
    bottom: "below",
    left: "left",
    right: "right",
};

/*
    The desktop layout: every panel is a dockview panel that can be dragged into another spot,
    stacked as tabs, split, floated or maximized. Editor groups are dock panels too, so a split
    editor can sit anywhere. The layout is saved and restored between sessions.
*/
export class DesktopShell implements Shell {
    readonly element = h("div", { className: "dock-host" });
    readonly onDidChangePanels = new Emitter<void>();
    readonly onDidChangeMaximized = new Emitter<void>();
    readonly availablePanels: readonly PanelKind[];
    readonly canSplitEditor = true;

    private readonly api: DockviewApi;
    private readonly groupByPanel = new Map<string, EditorGroup>();
    private readonly panelByGroup = new Map<EditorGroup, string>();
    private readonly disposables = new DisposableStore();
    // Set while the shell itself adds or removes panels, so the callbacks know not to react.
    private pendingGroup: EditorGroup | null = null;
    // Where the next editor group goes when a drop, not a split command, creates it.
    private nextPlacement: AddPanelPositionOptions | null = null;
    private adoptingGroup = false;
    private detaching = false;
    private sizesPending = false;
    private saveTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(private readonly deps: DesktopShellDependencies) {
        this.availablePanels = deps.terminal === null ? ["files", "extensions"] : ["files", "terminal", "extensions"];
        this.api = createDockview(this.element, {
            theme: { ...themeAbyssSpaced, name: "syntext", className: `${themeAbyssSpaced.className} syntext-dock`, gap: DOCK_GAP_PX },
            singleTabMode: "fullwidth",
            defaultRenderer: "always",
            getTabContextMenuItems: () => [],
            createComponent: (options) => this.createContent(options.id, options.name),
            createTabComponent: () => new PanelTab(),
            createRightHeaderActionComponent: (group) => new GroupActions(this, group),
        });

        this.disposables.add(deps.editors.onDidCreateGroup.on(({ group, beside, direction }) => this.addEditorPanel(group, beside, direction)));
        this.disposables.add(deps.editors.onDidRemoveGroup.on((group) => this.removeEditorPanel(group)));
        this.disposables.add(toDisposable(() => this.cancelSave()));
        const layoutListener = this.api.onDidLayoutChange(() => {
            this.scheduleSave();
            this.onDidChangePanels.emit();
        });
        this.disposables.add(toDisposable(() => layoutListener.dispose()));
        const maximizeListener = this.api.onDidMaximizedGroupChange(() => {
            this.onDidChangeMaximized.emit();
            this.onDidChangePanels.emit();
        });
        const dragListener = this.api.onUnhandledDragOver((event) => {
            if (this.acceptsAppDrag(event.nativeEvent, event.position, event.group)) {
                event.accept();
            }
        });
        const dropListener = this.api.onDidDrop((event) => {
            const drag = currentAppDrag(event.nativeEvent);
            if (drag !== null) {
                endAppDrag();
                void this.handleAppDrop(drag, event.position, event.group);
            }
        });
        this.disposables.add(
            toDisposable(() => {
                maximizeListener.dispose();
                dragListener.dispose();
                dropListener.dispose();
            }),
        );

        /*
            The dock is built before it is on screen, when it has no size, so dockview can only
            split it proportionally. The default panel sizes are applied once it is laid out;
            dockview lays out in an animation frame, so this waits for the frame after it.
        */
        const sizeObserver = new ResizeObserver(() => {
            if (this.sizesPending && this.element.clientWidth > 0) {
                requestAnimationFrame(() => {
                    if (this.sizesPending) {
                        this.applyDefaultSizes();
                    }
                });
            }
        });
        sizeObserver.observe(this.element);
        this.disposables.add(toDisposable(() => sizeObserver.disconnect()));

        if (!this.restoreLayout()) {
            this.buildDefaultLayout();
        }
    }

    dispose(): void {
        this.disposables.dispose();
        this.detaching = true;
        this.api.dispose();
    }

    // Open and on screen: a maximized group hides every panel outside it.
    isPanelVisible(kind: PanelKind): boolean {
        const panel = this.api.getPanel(kind);
        return panel !== undefined && (!this.api.hasMaximizedGroup() || panel.group.api.isMaximized());
    }

    togglePanel(kind: PanelKind): void {
        const panel = this.api.getPanel(kind);
        if (panel === undefined) {
            this.showPanel(kind, true);
        } else if (!this.isPanelVisible(kind)) {
            // Hidden by a maximized group: show it instead of closing it.
            this.showPanel(kind, true);
        } else if (!panel.api.isActive && panel.group.panels.length > 1) {
            // Stacked behind another tab: bring it forward rather than closing it.
            panel.api.setActive();
        } else {
            this.closePanel(kind);
        }
    }

    showPanel(kind: PanelKind, focus: boolean): void {
        if (!this.availablePanels.includes(kind)) {
            return;
        }
        const existing = this.api.getPanel(kind);
        if (this.api.hasMaximizedGroup() && existing?.group.api.isMaximized() !== true) {
            this.api.exitMaximizedGroup();
        }
        if (existing !== undefined) {
            existing.api.setActive();
        } else {
            this.addSidePanel(kind);
        }
        if (focus) {
            this.focusPanel(kind);
        }
        this.onDidChangePanels.emit();
    }

    showFilesTab(tab: FilesTab, focus: boolean): void {
        this.showPanel("files", false);
        this.deps.files.show(tab, focus);
    }

    resetLayout(): void {
        const groups = this.deps.editors.allGroups;
        const keep = this.deps.editors.activeGroup ?? groups[0] ?? null;
        for (const group of [...groups]) {
            if (group !== keep && keep !== null) {
                this.mergeInto(group, keep);
            }
        }
        this.detaching = true;
        try {
            this.api.clear();
        } finally {
            this.detaching = false;
        }
        this.groupByPanel.clear();
        this.panelByGroup.clear();
        this.buildDefaultLayout(keep);
    }

    // Header action: closes the dock panel. Editor groups ask about unsaved files first.
    closePanel(panelId: string): void {
        if (isPanelKind(panelId)) {
            const panel = this.api.getPanel(panelId);
            if (panel !== undefined) {
                this.detachPanel(panel);
            }
            this.onDidChangePanels.emit();
            return;
        }
        const group = this.groupByPanel.get(panelId);
        if (group === undefined) {
            return;
        }
        if (this.deps.editors.allGroups.length <= 1) {
            // The last editor group stays; closing it closes its files instead.
            void group.closeAll();
            return;
        }
        void this.deps.editors.removeGroup(group);
    }

    splitEditor(panelId: string, direction: SplitDirection): void {
        const group = this.groupByPanel.get(panelId);
        if (group === undefined) {
            return;
        }
        group.focus();
        this.deps.editors.splitActive(direction);
    }

    toggleFloating(group: DockviewGroupPanel): void {
        if (group.api.location.type === "floating") {
            const target = this.anchorGroup(group);
            const panel = group.activePanel;
            const direction = panel !== undefined && isPanelKind(panel.id) ? PANELS[panel.id].dockDirection : "right";
            group.api.moveTo(target === undefined ? {} : { group: target, position: direction === "below" ? "bottom" : direction });
            return;
        }
        this.api.addFloatingGroup(group);
    }

    toggleMaximized(group: DockviewGroupPanel): void {
        if (group.api.isMaximized()) {
            group.api.exitMaximized();
        } else {
            group.api.maximize();
        }
    }

    /*
        Editor tabs and explorer files can be dropped on an editor group to open there, or on
        any panel's edge (or the window's) to open in a new editor group on that side. The
        explorer and the editor tab strips handle drops inside themselves.
    */
    private acceptsAppDrag(nativeEvent: DragEvent | PointerEvent, position: Position, group: DockviewGroupPanel | undefined): boolean {
        const drag = currentAppDrag(nativeEvent);
        if (drag === null || (drag.kind === "files" && drag.files.length === 0)) {
            return false;
        }
        if (nativeEvent.target instanceof Element && nativeEvent.target.closest(".editor-tabs") !== null) {
            return false;
        }
        const panelId = group?.activePanel?.id;
        if (panelId === "files") {
            return false;
        }
        return position !== "center" || (panelId !== undefined && this.groupByPanel.has(panelId));
    }

    private async handleAppDrop(drag: AppDrag, position: Position, group: DockviewGroupPanel | undefined): Promise<void> {
        const panelId = group?.activePanel?.id;
        if (position === "center") {
            const target = panelId === undefined ? undefined : this.groupByPanel.get(panelId);
            if (target !== undefined) {
                await this.deps.editors.acceptDrop(target, drag);
            }
            return;
        }
        const direction = DIRECTION_OF_EDGE[position];
        this.nextPlacement = group === undefined ? { direction } : { referenceGroup: group, direction };
        let created: EditorGroup;
        try {
            created = this.deps.editors.createGroup(null, direction);
        } finally {
            this.nextPlacement = null;
        }
        await this.deps.editors.acceptDrop(created, drag);
    }

    private createContent(panelId: string, component: string): IContentRenderer {
        if (component === EDITOR_COMPONENT) {
            return this.createEditorContent(panelId);
        }
        if (isPanelKind(panelId)) {
            const hosted = this.hostedElement(panelId);
            if (hosted !== null) {
                return new HostedContent(hosted, panelId === "terminal" ? () => this.deps.terminal?.onShow() : null);
            }
        }
        // A saved layout can name a panel this build no longer has; it is removed after restoring.
        return new HostedContent(h("div", { className: "panel-empty", text: "This panel is not available." }), null);
    }

    private createEditorContent(panelId: string): IContentRenderer {
        let group = this.pendingGroup;
        if (group === null) {
            // Restoring a saved layout: the dock panel exists first and gets a fresh editor group.
            this.adoptingGroup = true;
            try {
                group = this.deps.editors.createGroup();
            } finally {
                this.adoptingGroup = false;
            }
        }
        this.pendingGroup = null;
        this.groupByPanel.set(panelId, group);
        this.panelByGroup.set(group, panelId);
        const owned = group;
        const emptyListener = owned.onDidBecomeEmpty.on(() => {
            if (this.deps.editors.allGroups.length > 1) {
                void this.deps.editors.removeGroup(owned);
            }
        });
        return new HostedContent(owned.element, null, () => {
            emptyListener.dispose();
            this.groupByPanel.delete(panelId);
            this.panelByGroup.delete(owned);
            if (!this.detaching && this.deps.editors.allGroups.includes(owned)) {
                this.retireGroup(owned);
            }
        });
    }

    private hostedElement(kind: PanelKind): HTMLElement | null {
        switch (kind) {
            case "files":
                return this.deps.files.element;
            case "terminal":
                return this.deps.terminal?.element ?? null;
            case "extensions":
                return this.deps.extensions.element;
        }
    }

    private focusPanel(kind: PanelKind): void {
        switch (kind) {
            case "files":
                this.deps.files.show(this.deps.files.selectedTab, true);
                break;
            case "terminal":
                this.deps.terminal?.focus();
                break;
            case "extensions":
                this.deps.extensions.element.focus();
                break;
        }
    }

    private addEditorPanel(group: EditorGroup, beside: EditorGroup | null, direction: SplitDirection = "right"): void {
        if (this.adoptingGroup) {
            return;
        }
        const besidePanel = beside === null ? undefined : this.panelByGroup.get(beside);
        const anyEditor = [...this.groupByPanel.keys()][0];
        const reference = besidePanel ?? anyEditor;
        const position = this.nextPlacement ?? (reference === undefined ? undefined : { referencePanel: reference, direction });
        this.pendingGroup = group;
        try {
            this.api.addPanel({
                id: this.freshEditorPanelId(group),
                component: EDITOR_COMPONENT,
                tabComponent: TAB_COMPONENT,
                title: EDITOR_TITLE,
                renderer: "always",
                ...(position === undefined ? {} : { position }),
            });
        } finally {
            this.pendingGroup = null;
        }
    }

    /*
        A restored layout keeps the editor panel ids of the last session, while editor groups
        count from 1 again, so a new group's own id can already name a dock panel.
    */
    private freshEditorPanelId(group: EditorGroup): string {
        let id = group.id;
        for (let suffix = 2; this.api.getPanel(id) !== undefined; suffix++) {
            id = `${group.id}-${suffix}`;
        }
        return id;
    }

    private removeEditorPanel(group: EditorGroup): void {
        const panelId = this.panelByGroup.get(group);
        const panel = panelId === undefined ? undefined : this.api.getPanel(panelId);
        if (panel !== undefined) {
            this.detachPanel(panel);
        }
    }

    private addSidePanel(kind: PanelKind): void {
        const info = PANELS[kind];
        const anchor = [...this.groupByPanel.keys()][0];
        const position = kind === "terminal" ? this.terminalPosition(anchor) : anchor === undefined ? { direction: info.dockDirection } : { referencePanel: anchor, direction: info.dockDirection };
        this.api.addPanel({
            id: kind,
            component: kind,
            tabComponent: TAB_COMPONENT,
            title: info.title,
            renderer: "always",
            position,
            ...(kind === "terminal" ? { initialHeight: TERMINAL_HEIGHT_PX } : { initialWidth: SIDE_PANEL_WIDTH_PX }),
        });
    }

    // The terminal opens under the files panel when that is docked, otherwise under the editors.
    private terminalPosition(editorPanel: string | undefined): { referencePanel: string; direction: "below" } | { direction: "below" } {
        const files = this.api.getPanel("files");
        if (files !== undefined && files.group.api.location.type === "grid") {
            return { referencePanel: "files", direction: "below" };
        }
        return editorPanel === undefined ? { direction: "below" } : { referencePanel: editorPanel, direction: "below" };
    }

    private buildDefaultLayout(existing: EditorGroup | null = null): void {
        const group = existing ?? this.deps.editors.activeGroup ?? this.deps.editors.allGroups[0] ?? null;
        if (group === null) {
            this.deps.editors.createGroup();
        } else {
            this.addEditorPanel(group, null);
        }
        this.addSidePanel("files");
        if (this.availablePanels.includes("terminal")) {
            this.addSidePanel("terminal");
        }
        const editorPanel = [...this.groupByPanel.keys()][0];
        if (editorPanel !== undefined) {
            this.api.getPanel(editorPanel)?.api.setActive();
        }
        this.sizesPending = true;
        if (this.element.clientWidth > 0) {
            this.applyDefaultSizes();
        }
    }

    private applyDefaultSizes(): void {
        this.sizesPending = false;
        this.api.getPanel("files")?.group.api.setSize({ width: SIDE_PANEL_WIDTH_PX });
        this.api.getPanel("terminal")?.group.api.setSize({ height: TERMINAL_HEIGHT_PX });
    }

    private restoreLayout(): boolean {
        const saved = this.deps.settings.get("dockLayout");
        if (saved === null || typeof saved !== "object") {
            return false;
        }
        const layout = saved as SerializedDockview;
        try {
            /*
                Restoring lays panels out at the dock's current size. While the dock is hidden that
                size is zero, which squashes every panel and loses the saved proportions, so the
                dock is first given the size it was saved at; dockview scales it once on screen.
            */
            if (this.element.clientWidth === 0 && layout.grid.width > 0 && layout.grid.height > 0) {
                this.api.layout(layout.grid.width, layout.grid.height, true);
            }
            this.api.fromJSON(layoutForRestore(layout, DOCK_GAP_PX));
        } catch (error: unknown) {
            this.deps.reportError("The saved panel layout could not be restored, so the default layout is used.", error);
            this.detaching = true;
            try {
                this.api.clear();
            } finally {
                this.detaching = false;
            }
            return false;
        }
        for (const panel of [...this.api.panels]) {
            const unavailable = isPanelKind(panel.id) ? !this.availablePanels.includes(panel.id) : !this.groupByPanel.has(panel.id);
            if (unavailable) {
                this.detachPanel(panel);
            }
        }
        if (this.groupByPanel.size === 0) {
            this.addEditorPanel(this.deps.editors.activeGroup ?? this.deps.editors.createGroup(), null);
        }
        return true;
    }

    // Removes a dock panel without treating it as the user closing an editor group.
    private detachPanel(panel: IDockviewPanel): void {
        this.detaching = true;
        try {
            this.api.removePanel(panel);
        } finally {
            this.detaching = false;
        }
    }

    // Moves a group's files into another group, then drops the now empty group.
    private mergeInto(source: EditorGroup, target: EditorGroup): void {
        for (const session of source.sessions) {
            target.open(session);
        }
        void this.deps.editors.removeGroup(source);
    }

    private retireGroup(group: EditorGroup): void {
        const survivor = this.deps.editors.allGroups.find((candidate) => candidate !== group);
        if (survivor === undefined) {
            return;
        }
        this.mergeInto(group, survivor);
    }

    // A docked editor group to attach a floating group to.
    private anchorGroup(exclude: DockviewGroupPanel): DockviewGroupPanel | undefined {
        for (const panelId of this.groupByPanel.keys()) {
            const group = this.api.getPanel(panelId)?.group;
            if (group !== undefined && group !== exclude && group.api.location.type === "grid") {
                return group;
            }
        }
        return this.api.groups.find((group) => group !== exclude && group.api.location.type === "grid");
    }

    isEditorPanel(panelId: string): boolean {
        return this.groupByPanel.has(panelId);
    }

    private scheduleSave(): void {
        this.cancelSave();
        // The proportional split dockview makes before the dock is on screen is not worth keeping.
        if (this.sizesPending) {
            return;
        }
        this.saveTimer = setTimeout(() => {
            this.saveTimer = null;
            this.deps.settings.set("dockLayout", this.api.toJSON());
        }, LAYOUT_SAVE_DELAY_MS);
    }

    private cancelSave(): void {
        if (this.saveTimer !== null) {
            clearTimeout(this.saveTimer);
            this.saveTimer = null;
        }
    }
}

/*
    Panel content owned by a long-lived object (the files panel, a terminal, an editor group).
    The dock only borrows the element, so disposing the renderer detaches it and nothing more.
*/
class HostedContent implements IContentRenderer {
    readonly element = h("div", { className: "dock-content" });

    constructor(
        private readonly content: HTMLElement,
        private readonly onShown: (() => void) | null,
        private readonly onDisposed: (() => void) | null = null,
    ) {
        this.element.append(content);
    }

    init(): void {
        this.onShown?.();
    }

    onShow(): void {
        this.onShown?.();
    }

    dispose(): void {
        this.content.remove();
        this.onDisposed?.();
    }
}

// The panel tab: a drag grip, the panel's icon and its title.
class PanelTab implements ITabRenderer {
    readonly element = h("div", { className: "dock-tab" });
    private readonly title = h("span", { className: "dock-tab-title" });
    private listener: { dispose(): void } | null = null;

    init(params: Parameters<ITabRenderer["init"]>[0]): void {
        const panelId = params.api.id;
        const iconName: IconName = isPanelKind(panelId) ? PANELS[panelId].icon : "file";
        this.element.append(icon("grip", "icon dock-tab-grip"), icon(iconName, "icon dock-tab-icon"), this.title);
        this.title.textContent = params.api.title ?? "";
        this.listener = params.api.onDidTitleChange((event) => {
            this.title.textContent = event.title;
        });
    }

    dispose(): void {
        this.listener?.dispose();
    }
}

// Split, float or dock, maximize and close, at the right end of each panel header.
class GroupActions implements IHeaderActionsRenderer {
    readonly element = h("div", { className: "dock-actions" });
    private readonly listeners: Array<{ dispose(): void }> = [];

    constructor(
        private readonly shell: DesktopShell,
        private readonly group: DockviewGroupPanel,
    ) {}

    init(): void {
        this.listeners.push(
            this.group.api.onDidActivePanelChange(() => this.render()),
            this.group.api.onDidLocationChange(() => this.render()),
            this.shell.onDidChangeMaximized.on(() => this.render()),
        );
        this.render();
    }

    dispose(): void {
        for (const listener of this.listeners) {
            listener.dispose();
        }
    }

    private render(): void {
        const panel = this.group.activePanel;
        if (panel === undefined) {
            this.element.replaceChildren();
            return;
        }
        const floating = this.group.api.location.type === "floating";
        const maximized = this.group.api.isMaximized();
        const buttons: HTMLButtonElement[] = [];
        if (this.shell.isEditorPanel(panel.id)) {
            buttons.push(
                iconButton({ icon: icon("split"), label: "Split Editor Right", onClick: () => this.shell.splitEditor(panel.id, "right") }),
                iconButton({ icon: icon("splitDown"), label: "Split Editor Down", onClick: () => this.shell.splitEditor(panel.id, "below") }),
            );
        }
        if (!maximized) {
            buttons.push(iconButton({ icon: icon(floating ? "panelBottom" : "float"), label: floating ? "Dock Panel" : "Float Panel", onClick: () => this.shell.toggleFloating(this.group) }));
        }
        // Floating panels cannot be maximized, so they only offer docking.
        if (!floating) {
            buttons.push(
                iconButton({
                    icon: icon(maximized ? "restorePanel" : "maximizePanel"),
                    label: maximized ? "Restore Panel" : "Maximize Panel",
                    onClick: () => this.shell.toggleMaximized(this.group),
                }),
            );
        }
        buttons.push(iconButton({ icon: icon("close"), label: "Close Panel", onClick: () => this.shell.closePanel(panel.id) }));
        this.element.replaceChildren(...buttons);
    }
}
