import type { EditorView } from "@codemirror/view";
import { Emitter } from "../core/emitter";
import { basename } from "../core/paths";
import type { AppDrag } from "../ui/drag-state";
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

/*
    All editor groups and which one has focus. Layout code (desktop dock or phone shell) only
    mounts the group elements; opening files, splitting and navigation history live here.
*/
export class EditorArea {
    private groups: EditorGroup[] = [];
    private focused: EditorGroup | null = null;
    private readonly backStack: EditorLocation[] = [];
    private readonly forwardStack: EditorLocation[] = [];

    readonly onDidCreateGroup = new Emitter<GroupCreation>();
    readonly onDidRemoveGroup = new Emitter<EditorGroup>();
    readonly onDidChangeActiveEditor = new Emitter<ActiveEditor | null>();
    readonly onDidChangeActiveView = new Emitter<EditorView>();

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

    async openFile(path: string, options: OpenOptions & { recordHistory?: boolean } = {}): Promise<void> {
        const session = await this.documents.open(path);
        if (options.recordHistory !== false) {
            this.pushHistory();
        }
        const group = this.focused ?? this.groups[0] ?? this.createGroup();
        group.open(session, { ...options, focus: options.focus ?? true });
        this.setFocused(group);
    }

    // Opens the active file in a new group beside the current one.
    splitActive(direction: SplitDirection = "right"): void {
        const current = this.activeEditor;
        const group = this.createGroup(this.focused, direction);
        if (current !== null) {
            const selection = current.group.view.state.selection.main;
            group.open(current.session, { selection: { anchor: selection.anchor, head: selection.head }, focus: true });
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
                const session = await this.documents.open(path);
                target.open(session, { index: position, focus: true });
                position = position === undefined ? undefined : position + 1;
            } catch (error: unknown) {
                this.host.reportError(`Could not open ${basename(path)}`, error);
            }
        }
        this.setFocused(target);
    }

    private moveEditor(path: string, sourceGroupId: string, target: EditorGroup, index?: number): void {
        const source = this.groupById(sourceGroupId);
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
            for (const session of deleted) {
                await group.closeSession(session);
            }
        }
    }

    // Ctrl+Tab and Ctrl+Shift+Tab: the next or previous tab in the group that has focus.
    showRelativeEditor(step: number): void {
        this.focused?.activateRelative(step);
    }

    async closeActiveEditor(): Promise<void> {
        await this.focused?.closeActive();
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
        return editor === null ? null : { path: editor.session.path, position: editor.group.view.state.selection.main.head };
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
