import type { AddPanelPositionOptions, DockviewApi, DockviewGroupPanel, IContentRenderer, IDockviewPanel, Position } from "dockview-core";
import { createDockview, themeAbyssSpaced } from "dockview-core/dist/dockview-core.js";
import { DisposableStore, Emitter, toDisposable } from "../core/emitter";
import type { EditorArea, SplitDirection } from "../editor/editor-area";
import type { EditorGroup } from "../editor/editor-group";
import { h, iconButton } from "../ui/dom";
import { currentAppDrag, endAppDrag, type AppDrag } from "../ui/drag-state";
import { icon } from "../ui/icons";

export interface EditorDockDependencies {
    editors: EditorArea;
}

const EDITOR_COMPONENT = "editor";

const DIRECTION_OF_EDGE: Readonly<Record<Exclude<Position, "center">, SplitDirection>> = {
    top: "above",
    bottom: "below",
    left: "left",
    right: "right",
};

/*
    The editor area: editor groups side by side or stacked, split in any direction and resized
    by dragging the line between them. Each group draws its own tab strip, so the dock's own
    group headers are hidden. Files and tabs dropped on a group's edge open in a new group there.
*/
export class EditorDock {
    readonly element = h("div", { className: "editor-dock" });
    readonly onDidChangeMaximized = new Emitter<void>();

    private readonly api: DockviewApi;
    private readonly groupByPanel = new Map<string, EditorGroup>();
    private readonly panelByGroup = new Map<EditorGroup, string>();
    private readonly disposables = new DisposableStore();
    // Set while the dock itself adds a panel for a group, so the content callback can claim it.
    private pendingGroup: EditorGroup | null = null;
    // Where the next editor group goes when a drop, not a split command, creates it.
    private nextPlacement: AddPanelPositionOptions | null = null;
    private detaching = false;

    constructor(private readonly deps: EditorDockDependencies) {
        this.api = createDockview(this.element, {
            theme: { ...themeAbyssSpaced, name: "syntext", className: `${themeAbyssSpaced.className} syntext-dock`, gap: 0 },
            singleTabMode: "fullwidth",
            defaultRenderer: "always",
            getTabContextMenuItems: () => [],
            createComponent: (options) => this.createEditorContent(options.id),
        });
        this.listen(this.api.onDidAddGroup((group) => this.hideHeader(group)));
        this.listen(
            this.api.onDidLayoutChange(() => {
                this.element.classList.toggle("single-group", this.groupByPanel.size <= 1);
            }),
        );
        this.listen(this.api.onDidMaximizedGroupChange(() => this.onDidChangeMaximized.emit()));
        this.listen(
            this.api.onUnhandledDragOver((event) => {
                if (this.acceptsAppDrag(event.nativeEvent, event.position, event.group)) {
                    event.accept();
                }
            }),
        );
        this.listen(
            this.api.onDidDrop((event) => {
                const drag = currentAppDrag(event.nativeEvent);
                if (drag !== null) {
                    endAppDrag();
                    void this.handleAppDrop(drag, event.position, event.group);
                }
            }),
        );
        this.disposables.add(deps.editors.onDidCreateGroup.on(({ group, beside, direction }) => this.addEditorPanel(group, beside, direction)));
        this.disposables.add(deps.editors.onDidRemoveGroup.on((group) => this.removeEditorPanel(group)));

        // Splits are not kept between launches: reopened files all go to one group.
        this.addEditorPanel(deps.editors.activeGroup ?? deps.editors.createGroup(), null);
    }

    dispose(): void {
        this.disposables.dispose();
        this.detaching = true;
        this.api.dispose();
    }

    get hasMaximizedGroup(): boolean {
        return this.api.hasMaximizedGroup();
    }

    // Brings every group back and merges them into one.
    reset(): void {
        const groups = this.deps.editors.allGroups;
        const keep = this.deps.editors.activeGroup ?? groups[0] ?? null;
        if (this.api.hasMaximizedGroup()) {
            this.api.exitMaximizedGroup();
        }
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
        this.addEditorPanel(keep ?? this.deps.editors.createGroup(), null);
    }

    // Maximizes the group, or brings the others back if it already is.
    toggleMaximized(group: EditorGroup): void {
        const panelId = this.panelByGroup.get(group);
        const dockGroup = panelId === undefined ? undefined : this.api.getPanel(panelId)?.group;
        if (dockGroup === undefined) {
            return;
        }
        if (dockGroup.api.isMaximized()) {
            dockGroup.api.exitMaximized();
        } else if (this.groupByPanel.size > 1) {
            dockGroup.api.maximize();
        }
    }

    private listen(disposable: { dispose(): void }): void {
        this.disposables.add(toDisposable(() => disposable.dispose()));
    }

    private hideHeader(group: DockviewGroupPanel): void {
        group.header.hidden = true;
    }

    /*
        Editor tabs and explorer files can be dropped on an editor group to open there, or on a
        group's edge to open in a new group on that side. Tab strips handle drops themselves.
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

    private createEditorContent(panelId: string): IContentRenderer {
        const group = this.pendingGroup;
        if (group === null) {
            throw new Error(`Dock panel ${panelId} was created without an editor group.`);
        }
        this.pendingGroup = null;
        this.groupByPanel.set(panelId, group);
        this.panelByGroup.set(group, panelId);
        const owned = group;
        const actions = new GroupActions(this, owned);
        const emptyListener = owned.onDidBecomeEmpty.on(() => {
            if (this.deps.editors.allGroups.length > 1) {
                void this.deps.editors.removeGroup(owned);
            }
        });
        return new HostedContent(owned.element, () => {
            emptyListener.dispose();
            actions.dispose();
            this.groupByPanel.delete(panelId);
            this.panelByGroup.delete(owned);
            if (!this.detaching && this.deps.editors.allGroups.includes(owned)) {
                this.retireGroup(owned);
            }
        });
    }

    // Close Group: the last group stays and closes its files instead.
    closeGroup(group: EditorGroup): void {
        if (this.deps.editors.allGroups.length <= 1) {
            void group.closeAll();
            return;
        }
        void this.deps.editors.removeGroup(group);
    }

    splitGroup(group: EditorGroup, direction: SplitDirection): void {
        group.focus();
        this.deps.editors.splitActive(direction);
    }

    isMaximized(group: EditorGroup): boolean {
        const panelId = this.panelByGroup.get(group);
        return panelId !== undefined && this.api.getPanel(panelId)?.group.api.isMaximized() === true;
    }

    private addEditorPanel(group: EditorGroup, beside: EditorGroup | null, direction: SplitDirection = "right"): void {
        // Creating the first group already announced it, so the constructor's call finds it placed.
        if (this.panelByGroup.has(group)) {
            return;
        }
        const besidePanel = beside === null ? undefined : this.panelByGroup.get(beside);
        const reference = besidePanel ?? [...this.groupByPanel.keys()][0];
        const position = this.nextPlacement ?? (reference === undefined ? undefined : { referencePanel: reference, direction });
        if (this.api.hasMaximizedGroup()) {
            this.api.exitMaximizedGroup();
        }
        this.pendingGroup = group;
        try {
            this.api.addPanel({
                id: group.id,
                component: EDITOR_COMPONENT,
                title: group.id,
                renderer: "always",
                ...(position === undefined ? {} : { position }),
            });
        } finally {
            this.pendingGroup = null;
        }
    }

    private removeEditorPanel(group: EditorGroup): void {
        const panelId = this.panelByGroup.get(group);
        const panel = panelId === undefined ? undefined : this.api.getPanel(panelId);
        if (panel !== undefined) {
            this.detachPanel(panel);
        }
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
        if (survivor !== undefined) {
            this.mergeInto(group, survivor);
        }
    }
}

/*
    An editor group lives as long as the editor area keeps it; the dock only borrows its
    element, so disposing the renderer detaches the element and nothing more.
*/
class HostedContent implements IContentRenderer {
    readonly element = h("div", { className: "dock-content" });

    constructor(
        private readonly content: HTMLElement,
        private readonly onDisposed: () => void,
    ) {
        this.element.append(content);
    }

    init(): void {
        // Nothing to set up: the group is already built.
    }

    dispose(): void {
        this.content.remove();
        this.onDisposed();
    }
}

// Split Right, Split Down, Maximize and Close Group at the end of a group's tab strip.
class GroupActions {
    private readonly listener: { dispose(): void };

    constructor(
        private readonly dock: EditorDock,
        private readonly group: EditorGroup,
    ) {
        this.listener = dock.onDidChangeMaximized.on(() => this.render());
        this.render();
    }

    dispose(): void {
        this.listener.dispose();
        this.group.toolbar.replaceChildren();
    }

    private render(): void {
        const maximized = this.dock.isMaximized(this.group);
        this.group.toolbar.replaceChildren(
            iconButton({ icon: icon("split"), label: "Split Editor Right", onClick: () => this.dock.splitGroup(this.group, "right") }),
            iconButton({ icon: icon("splitDown"), label: "Split Editor Down", onClick: () => this.dock.splitGroup(this.group, "below") }),
            iconButton({
                icon: icon(maximized ? "restorePanel" : "maximizePanel"),
                label: maximized ? "Restore Editor Groups" : "Maximize Editor Group",
                className: "maximize-group",
                onClick: () => this.dock.toggleMaximized(this.group),
            }),
            iconButton({ icon: icon("close"), label: "Close Group", className: "close-group", onClick: () => this.dock.closeGroup(this.group) }),
        );
    }
}
