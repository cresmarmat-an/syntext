import type { EditorView } from "@codemirror/view";
import { Emitter } from "../core/emitter";
import { basename } from "../core/paths";
import type { AppDrag } from "../ui/drag-state";
import type { ZoomStep } from "../viewers/viewer";
import { viewerKindFor } from "../viewers/viewer-kinds";
import type { DocumentManager } from "../workspace/document-manager";
import type { DocumentSession } from "../workspace/document-session";
import { EditorGroup, type EditorGroupHost, type OpenOptions } from "./editor-group";
import type { EditorPreferences } from "./editor-setup";

// Where a new group goes relative to the group it splits from.
export type SplitDirection = "left" | "right" | "above" | "below";

export interface GroupCreation {
    group: EditorGroup;
    beside: EditorGroup | null;
    direction: SplitDirection;
}

export interface EditorLocation {
    path: string;
    position: number;
}

export interface ActiveEditor {
    group: EditorGroup;
    session: DocumentSession;
}

const MAX_HISTORY = 50;
// Closed files remembered for Reopen Closed Editor.
const MAX_CLOSED = 20;

/*
    All editor groups and which one has focus. Layout code (desktop dock or phone shell) only
    mounts the group elements; opening files, splitting and navigation history live here.
*/
export class EditorArea {
    private groups: EditorGroup[] = [];
    private focused: EditorGroup | null = null;
    private readonly backStack: EditorLocation[] = [];
    private readonly forwardStack: EditorLocation[] = [];
    private readonly closedPaths: string[] = [];

    readonly onDidCreateGroup = new Emitter<GroupCreation>();
    readonly onDidRemoveGroup = new Emitter<EditorGroup>();
    readonly onDidChangeActiveEditor = new Emitter<ActiveEditor | null>();
    readonly onDidChangeActiveView = new Emitter<EditorView>();
    // Any group's tabs were opened, closed, moved or renamed.
    readonly onDidChangeTabs = new Emitter<void>();

    constructor(
        private readonly host: EditorGroupHost,
        private readonly documents: DocumentManager,
    ) {
        // The title bar and status bar show the active file's path, so a rename must reach them.
        documents.onDidChangePath.on((session) => {
            if (this.activeEditor?.session === session) {
                this.onDidChangeActiveEditor.emit(this.activeEditor);
            }
        });
    }

    get activeGroup(): EditorGroup | null {
        return this.focused;
    }

    get activeEditor(): ActiveEditor | null {
        const session = this.focused?.activeSession ?? null;
        return this.focused === null || session === null ? null : { group: this.focused, session };
    }

    // Path of the file shown in the focused group, whether as text or in a viewer.
    get activePath(): string | null {
        return this.focused?.activePath ?? null;
    }

    get allGroups(): readonly EditorGroup[] {
        return this.groups;
    }

    createGroup(beside: EditorGroup | null = null, direction: SplitDirection = "right"): EditorGroup {
        const group = new EditorGroup(this.host);
        this.groups.push(group);
        group.onDidFocus.on(() => this.setFocused(group));
        group.onDidRequestDrop.on(({ drag, index }) => void this.acceptDrop(group, drag, index));
        group.onDidChangeActive.on(() => {
            if (this.focused === group) {
                this.onDidChangeActiveEditor.emit(this.activeEditor);
            }
        });
        group.onDidChangeTabs.on(() => this.onDidChangeTabs.emit());
        group.onDidCloseTab.on((path) => this.rememberClosed(path));
        group.onDidChangeView.on((view) => {
            if (this.focused === group) {
                this.onDidChangeActiveView.emit(view);
            }
        });
        this.onDidCreateGroup.emit({ group, beside, direction });
        this.setFocused(group);
        return group;
    }

    // Closes the group's tabs (asking about unsaved files) and removes it. False if cancelled.
    async removeGroup(group: EditorGroup): Promise<boolean> {
        if (!(await group.closeAll())) {
            return false;
        }
        this.groups = this.groups.filter((candidate) => candidate !== group);
        group.dispose();
        if (this.focused === group) {
            this.setFocused(this.groups[this.groups.length - 1] ?? null);
        }
        this.onDidRemoveGroup.emit(group);
        return true;
    }

    // Opens a file as text, or in a read-only viewer when it is a picture, PDF, document or media file.
    async openFile(path: string, options: OpenOptions & { recordHistory?: boolean } = {}): Promise<void> {
        const kind = viewerKindFor(path);
        const session = kind === null ? await this.documents.open(path) : null;
        if (options.recordHistory !== false) {
            this.pushHistory();
        }
        const group = this.focused ?? this.groups[0] ?? this.createGroup();
        if (session === null && kind !== null) {
            group.openViewer(path, kind, { index: options.index, focus: options.focus ?? true });
        } else if (session !== null) {
            group.open(session, { ...options, focus: options.focus ?? true });
        }
        this.setFocused(group);
    }

    /*
        Opens the most recently closed file that is not open now. Skips files that can no longer
        be opened, such as deleted ones. False when there is nothing left to reopen.
    */
    async reopenClosedEditor(): Promise<boolean> {
        const open = new Set(this.groups.flatMap((group) => group.paths));
        for (let path = this.closedPaths.pop(); path !== undefined; path = this.closedPaths.pop()) {
            if (open.has(path)) {
                continue;
            }
            try {
                await this.openFile(path);
                return true;
            } catch {
                // Gone or unreadable since it was closed; try the one closed before it.
            }
        }
        return false;
    }

    private rememberClosed(path: string): void {
        const existing = this.closedPaths.lastIndexOf(path);
        if (existing >= 0) {
            this.closedPaths.splice(existing, 1);
        }
        this.closedPaths.push(path);
        if (this.closedPaths.length > MAX_CLOSED) {
            this.closedPaths.shift();
        }
    }

    // Opens the active file in a new group beside the current one.
    splitActive(direction: SplitDirection = "right"): void {
        const current = this.activeEditor;
        const source = this.focused;
        const viewerPath = source?.activePath ?? null;
        const viewerKind = viewerPath === null ? null : (source?.viewerKindOf(viewerPath) ?? null);
        const group = this.createGroup(this.focused, direction);
        if (current !== null) {
            const selection = current.group.view.state.selection.main;
            group.open(current.session, { selection: { anchor: selection.anchor, head: selection.head }, focus: true });
        } else if (viewerPath !== null && viewerKind !== null) {
            group.openViewer(viewerPath, viewerKind, { focus: true });
        }
    }

    groupById(id: string): EditorGroup | undefined {
        return this.groups.find((group) => group.id === id);
    }

    /*
        Handles a tab or files dropped on a group. A tab moves out of its old group (which
        closes when that was its last tab); files from the explorer open as new tabs.
    */
    async acceptDrop(target: EditorGroup, drag: AppDrag, index?: number): Promise<void> {
        if (drag.kind === "editor") {
            this.moveEditor(drag.path, drag.sourceGroupId, target, index);
            return;
        }
        let position = index;
        for (const path of drag.files) {
            try {
                const kind = viewerKindFor(path);
                if (kind === null) {
                    target.open(await this.documents.open(path), { index: position, focus: true });
                } else {
                    target.openViewer(path, kind, { index: position, focus: true });
                }
                position = position === undefined ? undefined : position + 1;
            } catch (error: unknown) {
                this.host.reportError(`Could not open ${basename(path)}`, error);
            }
        }
        this.setFocused(target);
    }

    private moveEditor(path: string, sourceGroupId: string, target: EditorGroup, index?: number): void {
        const source = this.groupById(sourceGroupId);
        const viewerKind = source?.viewerKindOf(path) ?? null;
        if (source !== undefined && viewerKind !== null) {
            target.openViewer(path, viewerKind, { index, focus: true });
            this.setFocused(target);
            if (source !== target) {
                void source.closePath(path);
            }
            return;
        }
        const session = this.documents.get(path);
        if (source === undefined || session === undefined || !source.sessions.includes(session)) {
            return;
        }
        const selection = source === target ? undefined : source.view.state.selection.main;
        target.open(session, {
            index,
            focus: true,
            ...(selection === undefined || source.activeSession !== session ? {} : { selection: { anchor: selection.anchor, head: selection.head } }),
        });
        this.setFocused(target);
        if (source !== target) {
            // The target now shows the file too, so this close never asks about unsaved edits.
            void source.closeSession(session);
        }
    }

    /*
        Closes tabs of files that were deleted on disk. Files with unsaved edits stay open so
        the text is not lost; saving them writes the file again.
    */
    async closeDeleted(path: string): Promise<void> {
        const deleted = this.documents.sessionsUnder(path).filter((session) => !session.isDirty);
        for (const group of [...this.groups]) {
            group.closeViewersUnder(path);
            for (const session of deleted) {
                await group.closeSession(session);
            }
        }
    }

    // Ctrl+Tab and Ctrl+Shift+Tab: the next or previous tab in the group that has focus.
    showRelativeEditor(step: number): void {
        this.focused?.activateRelative(step);
    }

    // Viewer tabs follow a rename or move on disk; text tabs follow through their documents.
    followMove(from: string, to: string): void {
        const before = this.activePath;
        for (const group of this.groups) {
            group.followMove(from, to);
        }
        if (this.activePath !== before) {
            this.onDidChangeActiveEditor.emit(this.activeEditor);
        }
    }

    async closeActiveEditor(): Promise<void> {
        await this.focused?.closeActive();
    }

    async closeOtherEditors(): Promise<void> {
        await this.focused?.closeOthers();
    }

    async closeSavedEditors(): Promise<void> {
        for (const group of this.groups) {
            await group.closeSaved();
        }
    }

    // Zooms the viewer in the focused group. False when it shows text, so the text size changes instead.
    zoomActiveViewer(step: ZoomStep): boolean {
        return this.focused?.zoomViewer(step) ?? false;
    }

    async saveActive(): Promise<void> {
        const session = this.activeEditor?.session;
        if (session !== undefined) {
            await this.documents.save(session);
        }
    }

    async goBack(): Promise<void> {
        await this.travel(this.backStack, this.forwardStack);
    }

    async goForward(): Promise<void> {
        await this.travel(this.forwardStack, this.backStack);
    }

    // Applies changed editor settings to every open editor.
    setPreferences(preferences: EditorPreferences): void {
        for (const group of this.groups) {
            group.setPreferences(preferences);
        }
    }

    // Closes every group's tabs, asking about unsaved files. False if the user cancelled.
    async closeAllEditors(): Promise<boolean> {
        for (const group of this.groups) {
            if (!(await group.closeAll())) {
                return false;
            }
        }
        return true;
    }

    private async travel(from: EditorLocation[], to: EditorLocation[]): Promise<void> {
        const target = from.pop();
        if (target === undefined) {
            return;
        }
        const current = this.currentLocation();
        if (current !== null) {
            to.push(current);
        }
        await this.openFile(target.path, { selection: { anchor: target.position }, recordHistory: false });
    }

    private pushHistory(): void {
        const current = this.currentLocation();
        if (current === null) {
            return;
        }
        const last = this.backStack[this.backStack.length - 1];
        if (last === undefined || last.path !== current.path || last.position !== current.position) {
            this.backStack.push(current);
            if (this.backStack.length > MAX_HISTORY) {
                this.backStack.shift();
            }
        }
        this.forwardStack.length = 0;
    }

    private currentLocation(): EditorLocation | null {
        const editor = this.activeEditor;
        if (editor !== null) {
            return { path: editor.session.path, position: editor.group.view.state.selection.main.head };
        }
        const path = this.activePath;
        return path === null ? null : { path, position: 0 };
    }

    private setFocused(group: EditorGroup | null): void {
        if (this.focused === group) {
            return;
        }
        this.focused = group;
        for (const candidate of this.groups) {
            candidate.element.classList.toggle("focused", candidate === group);
        }
        this.onDidChangeActiveEditor.emit(this.activeEditor);
    }
}
