import { EditorSelection, EditorState, Transaction, type ChangeSet, type Extension, type StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { Emitter } from "../core/emitter";
import { basename, dirname, isSameOrInside, pathSegments, rebasePath, relativePath } from "../core/paths";
import { wheelDeltaPixels } from "../core/wheel";
import { copyText } from "../ui/clipboard";
import { showContextMenu, type MenuItem } from "../ui/context-menu";
import { icon } from "../ui/icons";
import { h, iconButton } from "../ui/dom";
import { currentAppDrag, endAppDrag, startAppDrag, type AppDrag } from "../ui/drag-state";
import { logoMark } from "../ui/logo";
import { onContextMenu } from "../ui/long-press";
import { previewKindFor } from "../preview/preview-kinds";
import { PreviewPane, type PreviewLayout } from "../preview/preview-pane";
import { createViewer, type FileViewer, type ZoomStep } from "../viewers/viewer";
import type { ViewerKind } from "../viewers/viewer-kinds";
import type { DocumentManager } from "../workspace/document-manager";
import { peerEdit, type DocumentReplica, type DocumentSession } from "../workspace/document-session";
import { languageCompartment, preferencesCompartment, preferencesExtension, type EditorPreferences } from "./editor-setup";

export type CloseDecision = "save" | "discard" | "cancel";

export interface EditorGroupHost {
    readonly documents: DocumentManager;
    baseExtensions(): Extension;
    buildLanguageSupport(session: DocumentSession): Promise<Extension>;
    fileIcon(path: string, languageId: string): Element;
    confirmClose(session: DocumentSession): Promise<CloseDecision>;
    // File bytes for a viewer tab (picture, PDF, Word document, audio or video).
    readBytes(path: string): Promise<Uint8Array>;
    reportError(message: string, error: unknown): void;
    // Clickable first steps for a group with no open file; null shows a plain hint instead.
    createStartActions(): { element: HTMLElement; dispose(): void } | null;
    // The open folder, so the path above the editor starts there.
    workspaceRoot(): string | null;
    // A file's text for a preview: the unsaved text of an open editor, else the file on disk.
    readText(path: string): Promise<string>;
    // Opens a file that a preview links to.
    openFile(path: string): void;
}

export type PreviewToggleResult = "opened" | "closed" | "unsupported";

// Narrower groups open a preview in place of the editor rather than beside it.
const SIDE_BY_SIDE_MIN_WIDTH = 720;

export interface OpenOptions {
    // Selection to apply once the file is shown, as document offsets.
    selection?: { anchor: number; head?: number };
    focus?: boolean;
    // Tab position to open or move the file at; by default it goes after the active tab.
    index?: number | undefined;
}

export interface ViewerOpenOptions {
    focus?: boolean;
    index?: number | undefined;
}

export interface TabDrop {
    drag: AppDrag;
    index: number;
}

// One open text file inside a group. It is also a replica, so edits made elsewhere reach it.
class TextTab implements DocumentReplica {
    readonly type = "text";
    stash: EditorState | null;
    /*
        Where the tab was scrolled when it went to the background: the top line and the horizontal
        offset, so it comes back at the same text even if the font size changed meanwhile.
    */
    scroll: StateEffect<unknown> | null = null;
    languageRequest = 0;
    // The rendered preview of this file, kept while the tab is in the background.
    preview: PreviewPane | null = null;
    previewLayout: PreviewLayout = "side";
    readonly element: HTMLElement;
    // Run when the tab closes: detach from the session and stop listening to it.
    readonly cleanups: Array<() => void> = [];

    constructor(
        readonly session: DocumentSession,
        initialState: EditorState,
        private readonly group: EditorGroup,
    ) {
        this.stash = initialState;
        this.element = h("div", { className: "editor-tab", attrs: { role: "tab" } });
        this.cleanups.push(session.attach(this));
    }

    get path(): string {
        return this.session.path;
    }

    applyPeerChanges(changes: ChangeSet): void {
        this.group.applyToTab(this, { changes, annotations: [peerEdit.of(true), Transaction.addToHistory.of(false)] });
    }
}

// One file shown read-only by a viewer: a picture, PDF, Word document, audio or video.
class ViewerTab {
    readonly type = "viewer";
    readonly element: HTMLElement = h("div", { className: "editor-tab", attrs: { role: "tab" } });
    // Holds the loading message, then the viewer; moved in and out of the group's viewer area.
    readonly content: HTMLElement = h("div", { className: "viewer-content", attrs: { tabindex: "-1" } });
    readonly cleanups: Array<() => void> = [];
    viewer: FileViewer | null = null;
    // Scroll offsets of the viewer while the tab is in the background.
    scroll: { top: number; left: number } | null = null;
    closed = false;

    constructor(
        public path: string,
        readonly kind: ViewerKind,
    ) {}
}

type GroupTab = TextTab | ViewerTab;

// What a list of open files needs to know about one tab.
export interface TabSummary {
    readonly path: string;
    readonly languageId: string;
    readonly dirty: boolean;
    // Pictures, PDFs and other files shown by a viewer.
    readonly readOnly: boolean;
    readonly active: boolean;
}

let nextGroupId = 1;

/*
    A tab strip plus one CodeMirror view. Switching tabs swaps the view's state, so every tab
    keeps its own undo history, selection and scroll position.
*/
export class EditorGroup {
    readonly id = `editor-${nextGroupId++}`;
    readonly element: HTMLElement;
    readonly view: EditorView;
    // Buttons at the end of the tab strip; the layout puts split, maximize and close here.
    readonly toolbar = h("div", { className: "editor-group-actions" });
    private readonly viewerHost = h("div", { className: "viewer-host" });
    private readonly previewHost = h("div", { className: "preview-host" });
    private readonly previewButton: HTMLButtonElement;
    private readonly breadcrumbs = h("div", { className: "editor-breadcrumbs", attrs: { "aria-label": "File path" } });
    private readonly tabStrip: HTMLElement;
    private readonly emptyState: HTMLElement;
    private readonly startActions: { element: HTMLElement; dispose(): void } | null;
    private tabs: GroupTab[] = [];
    private active: GroupTab | null = null;

    // The visible tab changed; carries its text session, or null for a viewer or no tab.
    readonly onDidChangeActive = new Emitter<DocumentSession | null>();
    // Tabs were opened, closed, moved or renamed.
    readonly onDidChangeTabs = new Emitter<void>();
    // Selection or text of the visible editor changed.
    readonly onDidChangeView = new Emitter<EditorView>();
    readonly onDidFocus = new Emitter<void>();
    readonly onDidBecomeEmpty = new Emitter<void>();
    // A tab or file was dropped on this group's tab strip.
    readonly onDidRequestDrop = new Emitter<TabDrop>();
    // A tab was closed; carries its file path, so the file can be reopened.
    readonly onDidCloseTab = new Emitter<string>();

    constructor(private readonly host: EditorGroupHost) {
        this.tabStrip = h("div", { className: "editor-tabs", attrs: { role: "tablist" } });
        this.tabStrip.addEventListener("dragover", (event) => this.handleTabDragOver(event));
        this.tabStrip.addEventListener("dragleave", (event) => {
            if (event.relatedTarget === null || !this.tabStrip.contains(event.relatedTarget as Node)) {
                this.showDropMarker(null);
            }
        });
        this.tabStrip.addEventListener("drop", (event) => this.handleTabDrop(event));
        // The strip hides its scrollbar, so a plain mouse wheel scrolls hidden tabs into view.
        this.tabStrip.addEventListener(
            "wheel",
            (event) => {
                if (event.ctrlKey || event.metaKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
                    return;
                }
                event.preventDefault();
                this.tabStrip.scrollLeft += wheelDeltaPixels(event.deltaY, event.deltaMode);
            },
            { passive: false },
        );
        this.startActions = host.createStartActions();
        this.emptyState = h(
            "div",
            { className: "editor-empty" },
            logoMark("logo-mark editor-empty-mark"),
            this.startActions?.element ?? h("div", { className: "editor-empty-text", text: "Open a file from the Explorer or Go to File" }),
        );
        const viewHost = h("div", { className: "editor-host" });
        this.previewButton = iconButton({ icon: icon("preview"), label: "Toggle Preview (Ctrl+Shift+V)", onClick: () => this.togglePreview() });
        this.previewButton.classList.add("editor-preview-toggle");
        const header = h("div", { className: "editor-group-header" }, this.tabStrip, this.previewButton, this.toolbar);
        const body = h("div", { className: "editor-body" }, viewHost, this.previewHost);
        this.element = h("section", { className: "editor-group" }, header, this.breadcrumbs, body, this.viewerHost, this.emptyState);
        this.view = new EditorView({
            parent: viewHost,
            state: EditorState.create({ doc: "" }),
            dispatchTransactions: (transactions, view) => this.handleTransactions(transactions, view),
        });
        this.view.contentDOM.addEventListener("focus", () => this.onDidFocus.emit());
        this.view.scrollDOM.addEventListener("scroll", () => this.syncPreviewScroll(), { passive: true });
        this.element.addEventListener("mousedown", () => this.onDidFocus.emit(), { capture: true });
        this.render();
    }

    get activeSession(): DocumentSession | null {
        return this.active?.type === "text" ? this.active.session : null;
    }

    // Path of the visible tab, text or viewer.
    get activePath(): string | null {
        return this.active?.path ?? null;
    }

    get sessions(): DocumentSession[] {
        return this.textTabs().map((tab) => tab.session);
    }

    // Paths of every tab in strip order, viewers included.
    get paths(): string[] {
        return this.tabs.map((tab) => tab.path);
    }

    // Every tab in strip order, for lists of open files such as the phone's Tabs sheet.
    get tabSummaries(): TabSummary[] {
        return this.tabs.map((tab) => ({
            path: tab.path,
            languageId: tab.type === "text" ? tab.session.languageId : "plaintext",
            dirty: tab.type === "text" && tab.session.isDirty,
            readOnly: tab.type === "viewer",
            active: tab === this.active,
        }));
    }

    // Shows the tab that has `path`. False when no tab has it.
    activatePath(path: string): boolean {
        const tab = this.tabs.find((candidate) => candidate.path === path);
        if (tab === undefined) {
            return false;
        }
        this.activate(tab);
        return true;
    }

    viewerKindOf(path: string): ViewerKind | null {
        const tab = this.tabs.find((candidate) => candidate.path === path);
        return tab?.type === "viewer" ? tab.kind : null;
    }

    get isEmpty(): boolean {
        return this.tabs.length === 0;
    }

    open(session: DocumentSession, options: OpenOptions = {}): void {
        let tab = this.textTabs().find((candidate) => candidate.session === session);
        if (tab === undefined) {
            tab = this.createTab(session);
            this.insertTab(tab, options.index);
        } else if (options.index !== undefined) {
            this.moveTab(tab, options.index);
        }
        this.activate(tab);
        if (options.selection !== undefined) {
            this.reveal(options.selection.anchor, options.selection.head ?? options.selection.anchor);
        }
        if (options.focus === true) {
            this.view.focus();
        }
        this.onDidChangeTabs.emit();
    }

    // Opens a file in a read-only viewer tab, or shows the tab that already has it.
    openViewer(path: string, kind: ViewerKind, options: ViewerOpenOptions = {}): void {
        let tab = this.viewerTabs().find((candidate) => candidate.path === path);
        if (tab === undefined) {
            tab = this.createViewerTab(path, kind);
            this.insertTab(tab, options.index);
        } else if (options.index !== undefined) {
            this.moveTab(tab, options.index);
        }
        this.activate(tab);
        if (options.focus === true) {
            this.focus();
        }
        this.onDidChangeTabs.emit();
    }

    // Applies a rename or move on disk to viewer tabs; text tabs follow their session.
    followMove(from: string, to: string): void {
        let changed = false;
        for (const tab of this.viewerTabs()) {
            if (isSameOrInside(from, tab.path)) {
                tab.path = rebasePath(tab.path, from, to);
                changed = true;
            }
        }
        if (changed) {
            this.render();
            this.onDidChangeTabs.emit();
        }
    }

    // Closes viewer tabs of files at or under `path`, after they were deleted.
    closeViewersUnder(path: string): void {
        for (const tab of this.viewerTabs().filter((candidate) => isSameOrInside(path, candidate.path))) {
            void this.closeTab(tab);
        }
    }

    // Zooms the visible viewer. False when a text file or nothing is shown, so the caller zooms text.
    zoomViewer(step: ZoomStep): boolean {
        const viewer = this.active?.type === "viewer" ? this.active.viewer : null;
        if (viewer?.zoom === undefined) {
            return this.active?.type === "viewer";
        }
        viewer.zoom(step);
        return true;
    }

    /*
        Opens or closes the rendered preview of the visible text file. Wide groups show it beside
        the text; narrow groups and phones show it in place of the text.
    */
    togglePreview(): PreviewToggleResult {
        const tab = this.active;
        if (tab?.type !== "text") {
            return "unsupported";
        }
        if (tab.preview !== null) {
            this.closePreview(tab);
            return "closed";
        }
        return this.openPreview(tab) ? "opened" : "unsupported";
    }

    reveal(anchor: number, head: number = anchor): void {
        const length = this.view.state.doc.length;
        const selection = EditorSelection.single(Math.min(anchor, length), Math.min(head, length));
        this.view.dispatch({ selection, effects: EditorView.scrollIntoView(selection.main, { y: "center" }) });
    }

    focus(): void {
        if (this.active?.type === "text") {
            this.view.focus();
        } else if (this.active?.type === "viewer") {
            this.active.content.focus({ preventScroll: true });
        }
    }

    async closeSession(session: DocumentSession): Promise<boolean> {
        const tab = this.textTabs().find((candidate) => candidate.session === session);
        return tab === undefined ? true : this.closeTab(tab);
    }

    async closePath(path: string): Promise<boolean> {
        const tab = this.tabs.find((candidate) => candidate.path === path);
        return tab === undefined ? true : this.closeTab(tab);
    }

    // Shows the tab `step` places after the active one, wrapping around at either end.
    activateRelative(step: number): void {
        if (this.active === null || this.tabs.length < 2) {
            return;
        }
        const count = this.tabs.length;
        const index = (((this.tabs.indexOf(this.active) + step) % count) + count) % count;
        const tab = this.tabs[index];
        if (tab !== undefined) {
            this.activate(tab);
            this.focus();
        }
    }

    async closeActive(): Promise<boolean> {
        return this.active === null ? true : this.closeTab(this.active);
    }

    // Closes every tab, asking about unsaved files. Returns false if the user cancelled.
    async closeAll(): Promise<boolean> {
        return this.closeTabs([...this.tabs]);
    }

    // Closes every tab but the active one.
    async closeOthers(): Promise<boolean> {
        return this.closeTabs(this.tabs.filter((tab) => tab !== this.active));
    }

    // Closes the tabs after the active one.
    async closeToRight(): Promise<boolean> {
        const active = this.active;
        return active === null ? true : this.closeTabs(this.tabs.slice(this.tabs.indexOf(active) + 1));
    }

    // Closes tabs without unsaved changes; viewers never have any.
    async closeSaved(): Promise<boolean> {
        return this.closeTabs(this.tabs.filter((tab) => tab.type === "viewer" || !tab.session.isDirty));
    }

    setPreferences(preferences: EditorPreferences): void {
        const effects = preferencesCompartment.reconfigure(preferencesExtension(preferences));
        for (const tab of this.textTabs()) {
            this.applyToTab(tab, { effects });
        }
    }

    dispose(): void {
        for (const tab of this.tabs) {
            this.releaseTab(tab);
        }
        this.tabs = [];
        this.active = null;
        this.startActions?.dispose();
        this.view.destroy();
    }

    // Applies a change to a tab, whether it is on screen or waiting in the background.
    applyToTab(tab: TextTab, spec: { changes?: ChangeSet; effects?: StateEffect<unknown>; annotations?: Array<ReturnType<typeof peerEdit.of>> }): void {
        if (tab === this.active) {
            this.view.dispatch(spec);
        } else if (tab.stash !== null) {
            const transaction = tab.stash.update(spec);
            tab.stash = transaction.state;
            tab.scroll = tab.scroll?.map(transaction.changes) ?? null;
        }
    }

    private openPreview(tab: TextTab): boolean {
        const kind = previewKindFor(tab.path, tab.session.languageId);
        if (kind === null) {
            return false;
        }
        tab.previewLayout = this.canShowBeside() ? "side" : "only";
        tab.preview = new PreviewPane({
            kind,
            host: {
                readBytes: (path) => this.host.readBytes(path),
                readText: (path) => this.host.readText(path),
                workspaceRoot: () => this.host.workspaceRoot(),
                openFile: (path) => this.host.openFile(path),
            },
            path: () => tab.path,
            languageId: () => tab.session.languageId,
            reveal: (line, column) => this.revealFromPreview(tab, line, column),
            toggleLayout: () => {
                tab.previewLayout = tab.previewLayout === "side" ? "only" : "side";
                this.render();
            },
            close: () => {
                this.closePreview(tab);
                this.focus();
            },
        });
        tab.preview.update(tab.session.doc);
        this.render();
        if (tab.previewLayout === "side") {
            requestAnimationFrame(() => this.syncPreviewScroll());
        }
        return true;
    }

    private closePreview(tab: TextTab): void {
        tab.preview?.dispose();
        tab.preview = null;
        this.render();
    }

    // Rebuilds or closes a preview after the file was renamed or its language changed.
    private syncPreviewKind(tab: TextTab): void {
        if (tab.preview === null) {
            return;
        }
        const kind = previewKindFor(tab.path, tab.session.languageId);
        if (kind === tab.preview.kind) {
            return;
        }
        const layout = tab.previewLayout;
        tab.preview.dispose();
        tab.preview = null;
        if (kind !== null && this.openPreview(tab)) {
            tab.previewLayout = this.canShowBeside() ? layout : "only";
        }
        this.render();
    }

    // Moves the cursor to a place the preview points at, such as the line of a data mistake.
    private revealFromPreview(tab: TextTab, line: number, column: number): void {
        if (this.active !== tab) {
            return;
        }
        if (tab.previewLayout === "only") {
            if (this.canShowBeside()) {
                tab.previewLayout = "side";
                this.render();
            } else {
                this.closePreview(tab);
            }
        }
        const doc = this.view.state.doc;
        const target = doc.line(Math.min(Math.max(line, 1), doc.lines));
        this.reveal(target.from + Math.min(Math.max(column - 1, 0), target.length));
        this.view.focus();
    }

    // Phones have no room for text and preview side by side.
    private canShowBeside(): boolean {
        return this.element.closest(".workbench.mobile") === null && this.element.clientWidth >= SIDE_BY_SIDE_MIN_WIDTH;
    }

    // Keeps a side-by-side preview at the part of the file the editor shows.
    private syncPreviewScroll(): void {
        const tab = this.active;
        if (tab?.type !== "text" || tab.preview === null || tab.previewLayout !== "side") {
            return;
        }
        const scroller = this.view.scrollDOM;
        if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
            tab.preview.scrollToLine(Number.POSITIVE_INFINITY);
            return;
        }
        const top = scroller.scrollTop - this.view.documentPadding.top;
        const block = this.view.lineBlockAtHeight(Math.max(top, 0));
        const firstLine = this.view.state.doc.lineAt(block.from).number - 1;
        const within = block.height > 0 ? Math.min(Math.max((top - block.top) / block.height, 0), 1) : 0;
        tab.preview.scrollToLine(firstLine + within);
    }

    private textTabs(): TextTab[] {
        return this.tabs.filter((tab): tab is TextTab => tab.type === "text");
    }

    private viewerTabs(): ViewerTab[] {
        return this.tabs.filter((tab): tab is ViewerTab => tab.type === "viewer");
    }

    // Puts a new tab at `index`, or after the active tab.
    private insertTab(tab: GroupTab, index: number | undefined): void {
        const insertAt = index ?? (this.active === null ? this.tabs.length : this.tabs.indexOf(this.active) + 1);
        this.tabs.splice(Math.min(Math.max(insertAt, 0), this.tabs.length), 0, tab);
    }

    // Closes tabs one by one; stops and returns false when the user cancels a close.
    private async closeTabs(tabs: readonly GroupTab[]): Promise<boolean> {
        for (const tab of tabs) {
            if (!(await this.closeTab(tab))) {
                return false;
            }
        }
        return true;
    }

    // Moves a tab to `index`, counted as if the tab were not in the strip yet.
    private moveTab(tab: GroupTab, index: number): void {
        const from = this.tabs.indexOf(tab);
        this.tabs.splice(from, 1);
        const target = index > from ? index - 1 : index;
        this.tabs.splice(Math.min(Math.max(target, 0), this.tabs.length), 0, tab);
    }

    private createTab(session: DocumentSession): TextTab {
        const state = EditorState.create({ doc: session.doc, extensions: this.host.baseExtensions() });
        const tab = new TextTab(session, state, this);
        this.wireTab(tab);
        const dirtyListener = session.onDidChangeDirty.on(() => this.render());
        const languageListener = session.onDidChangeLanguage.on(() => {
            this.loadLanguage(tab);
            this.syncPreviewKind(tab);
        });
        const pathListener = session.onDidChangePath.on(() => {
            this.syncPreviewKind(tab);
            this.render();
        });
        tab.cleanups.push(
            () => dirtyListener.dispose(),
            () => languageListener.dispose(),
            () => pathListener.dispose(),
        );
        this.loadLanguage(tab);
        return tab;
    }

    private createViewerTab(path: string, kind: ViewerKind): ViewerTab {
        const tab = new ViewerTab(path, kind);
        this.wireTab(tab);
        tab.content.append(h("div", { className: "viewer-message", text: `Opening ${basename(path)}` }));
        this.host
            .readBytes(path)
            .then((bytes) => createViewer(kind, { path, bytes }))
            .then(
                (viewer) => {
                    if (tab.closed) {
                        viewer.dispose();
                        return;
                    }
                    tab.viewer = viewer;
                    tab.content.replaceChildren(viewer.element);
                },
                (error: unknown) => {
                    if (tab.closed) {
                        return;
                    }
                    const detail = error instanceof Error ? error.message : String(error);
                    tab.content.replaceChildren(h("div", { className: "viewer-message", text: `${basename(path)} could not be opened. ${detail}` }));
                },
            );
        return tab;
    }

    // Dragging, clicking, middle-click and the tab menu, the same for text and viewer tabs.
    private wireTab(tab: GroupTab): void {
        tab.element.draggable = true;
        tab.element.addEventListener("dragstart", (event) => {
            startAppDrag({ kind: "editor", path: tab.path, sourceGroupId: this.id }, event.dataTransfer);
            tab.element.classList.add("dragging");
        });
        tab.element.addEventListener("dragend", () => tab.element.classList.remove("dragging"));
        tab.element.addEventListener("mousedown", (event) => {
            if (event.button === 1) {
                event.preventDefault();
                void this.closeTab(tab);
            }
        });
        // Middle-click on Linux would also paste the selection into the editor.
        tab.element.addEventListener("auxclick", (event) => {
            if (event.button === 1) {
                event.preventDefault();
            }
        });
        tab.element.addEventListener("click", () => {
            this.activate(tab);
            this.focus();
        });
        tab.cleanups.push(onContextMenu(tab.element, (x, y) => this.openTabMenu(tab, x, y)));
    }

    private openTabMenu(tab: GroupTab, x: number, y: number): void {
        this.activate(tab);
        const index = this.tabs.indexOf(tab);
        const root = this.host.workspaceRoot();
        const items: MenuItem[] = [
            { label: "Close", icon: "close", shortcut: "Ctrl+W", run: () => void this.closeTab(tab) },
            { label: "Close Others", run: () => void this.closeOthers(), disabled: this.tabs.length < 2 },
            { label: "Close to the Right", run: () => void this.closeToRight(), disabled: index === this.tabs.length - 1 },
            { label: "Close Saved", run: () => void this.closeSaved() },
            { label: "Close All", run: () => void this.closeAll() },
            "separator",
            { label: "Copy Path", icon: "copy", run: () => void copyText(tab.path) },
        ];
        if (root !== null && isSameOrInside(root, tab.path)) {
            items.push({ label: "Copy Relative Path", run: () => void copyText(relativePath(root, tab.path)) });
        }
        showContextMenu(items, x, y);
    }

    private loadLanguage(tab: TextTab): void {
        const request = ++tab.languageRequest;
        this.host
            .buildLanguageSupport(tab.session)
            .then((support) => {
                if (request === tab.languageRequest && this.tabs.includes(tab)) {
                    this.applyToTab(tab, { effects: languageCompartment.reconfigure(support) });
                    this.render();
                }
            })
            .catch((error: unknown) => this.host.reportError(`Language support for ${basename(tab.session.path)} failed to load.`, error));
    }

    private activate(tab: GroupTab): void {
        if (tab === this.active) {
            this.render();
            return;
        }
        this.deactivateCurrent();
        if (tab.type === "viewer") {
            this.showViewer(tab);
            return;
        }
        const state = tab.stash;
        tab.stash = null;
        this.active = tab;
        if (state !== null) {
            this.view.setState(state);
        }
        tab.preview?.update(tab.session.doc);
        const scroll = tab.scroll;
        tab.scroll = null;
        // Restored on the next frame, once the switched-in text has been drawn.
        requestAnimationFrame(() => {
            if (this.active !== tab) {
                return;
            }
            if (scroll !== null) {
                this.view.dispatch({ effects: scroll });
            } else {
                this.view.scrollDOM.scrollTo(0, 0);
            }
            this.syncPreviewScroll();
        });
        this.render();
        this.onDidChangeActive.emit(tab.session);
    }

    // Puts the visible tab in the background, keeping its text state or viewer scroll.
    private deactivateCurrent(): void {
        const current = this.active;
        if (current?.type === "text") {
            current.stash = this.view.state;
            current.scroll = this.view.scrollSnapshot();
            // The hidden view must not keep handing edits to a tab that is in the background.
            this.view.setState(EditorState.create({ doc: "" }));
        } else if (current?.type === "viewer") {
            const scroller = current.content.querySelector<HTMLElement>(".viewer-scroll");
            current.scroll = scroller === null ? null : { top: scroller.scrollTop, left: scroller.scrollLeft };
            current.content.remove();
        }
        this.active = null;
    }

    private showViewer(tab: ViewerTab): void {
        this.active = tab;
        this.viewerHost.replaceChildren(tab.content);
        const scroll = tab.scroll;
        tab.scroll = null;
        if (scroll !== null) {
            requestAnimationFrame(() => {
                const scroller = tab.content.querySelector<HTMLElement>(".viewer-scroll");
                scroller?.scrollTo(scroll.left, scroll.top);
            });
        }
        this.render();
        this.onDidChangeActive.emit(null);
    }

    private async closeTab(tab: GroupTab): Promise<boolean> {
        if (tab.type === "text" && !(await this.settleUnsaved(tab.session))) {
            return false;
        }
        const index = this.tabs.indexOf(tab);
        if (index < 0) {
            return true;
        }
        this.tabs.splice(index, 1);
        this.releaseTab(tab);
        this.onDidCloseTab.emit(tab.path);
        if (tab === this.active) {
            this.deactivateCurrent();
            const next = this.tabs[Math.min(index, this.tabs.length - 1)];
            if (next !== undefined) {
                this.activate(next);
            } else {
                this.render();
                this.onDidChangeActive.emit(null);
                this.onDidBecomeEmpty.emit();
            }
        } else {
            this.render();
        }
        this.onDidChangeTabs.emit();
        return true;
    }

    // Asks about unsaved edits before the last tab of a file closes. False if the user cancelled.
    private async settleUnsaved(session: DocumentSession): Promise<boolean> {
        if (session.isDirty && session.replicaCount === 1) {
            const decision = await this.host.confirmClose(session);
            if (decision === "cancel") {
                return false;
            }
            if (decision === "save") {
                try {
                    await this.host.documents.save(session);
                } catch (error: unknown) {
                    this.host.reportError(`Could not save ${basename(session.path)}.`, error);
                    return false;
                }
            }
        }
        return true;
    }

    private releaseTab(tab: GroupTab): void {
        for (const cleanup of tab.cleanups) {
            cleanup();
        }
        if (tab.type === "text") {
            tab.preview?.dispose();
            tab.preview = null;
            this.host.documents.release(tab.session);
        } else {
            tab.closed = true;
            tab.viewer?.dispose();
            tab.viewer = null;
        }
    }

    private handleTransactions(transactions: readonly Transaction[], view: EditorView): void {
        view.update(transactions);
        const tab = this.active;
        if (tab?.type !== "text") {
            return;
        }
        for (const transaction of transactions) {
            if (transaction.docChanged && transaction.annotation(peerEdit) !== true) {
                tab.session.recordEdit(tab, transaction);
            }
        }
        if (tab.preview !== null && transactions.some((transaction) => transaction.docChanged)) {
            tab.preview.update(view.state.doc);
        }
        if (transactions.some((transaction) => transaction.docChanged || transaction.selection !== undefined)) {
            this.onDidChangeView.emit(view);
        }
    }

    // Where a drop at this pointer position lands in the tab strip.
    private dropIndexAt(clientX: number): number {
        const index = this.tabs.findIndex((tab) => {
            const bounds = tab.element.getBoundingClientRect();
            return clientX < bounds.left + bounds.width / 2;
        });
        return index < 0 ? this.tabs.length : index;
    }

    private handleTabDragOver(event: DragEvent): void {
        const drag = currentAppDrag(event);
        if (drag === null || (drag.kind === "files" && drag.files.length === 0)) {
            return;
        }
        event.preventDefault();
        if (event.dataTransfer !== null) {
            event.dataTransfer.dropEffect = drag.kind === "files" ? "copy" : "move";
        }
        this.showDropMarker(this.dropIndexAt(event.clientX));
    }

    private handleTabDrop(event: DragEvent): void {
        const drag = currentAppDrag(event);
        this.showDropMarker(null);
        if (drag === null) {
            return;
        }
        // Handled here, so the dock does not also treat it as a drop on the panel.
        event.preventDefault();
        event.stopPropagation();
        endAppDrag();
        this.onDidRequestDrop.emit({ drag, index: this.dropIndexAt(event.clientX) });
    }

    // Draws the insertion line before the tab at `index`, or after the last tab.
    private showDropMarker(index: number | null): void {
        this.tabs.forEach((tab, position) => {
            tab.element.classList.toggle("drop-before", index === position);
            tab.element.classList.toggle("drop-after", index === this.tabs.length && position === this.tabs.length - 1);
        });
        this.tabStrip.classList.toggle("drop-target", index !== null);
    }

    private render(): void {
        this.element.classList.toggle("is-empty", this.tabs.length === 0);
        this.element.classList.toggle("showing-viewer", this.active?.type === "viewer");
        this.renderPreview();
        const nameCounts = new Map<string, number>();
        for (const tab of this.tabs) {
            const name = basename(tab.path);
            nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
        }
        for (const tab of this.tabs) {
            this.renderTab(tab, (nameCounts.get(basename(tab.path)) ?? 0) > 1);
        }
        this.tabStrip.replaceChildren(...this.tabs.map((tab) => tab.element));
        this.active?.element.scrollIntoView({ block: "nearest", inline: "nearest" });
        this.renderBreadcrumbs();
    }

    // Shows the active tab's preview, and the header button only for files that have one.
    private renderPreview(): void {
        const tab = this.active?.type === "text" ? this.active : null;
        const preview = tab?.preview ?? null;
        const layout = tab?.previewLayout ?? "side";
        this.element.classList.toggle("previewing-side", preview !== null && layout === "side");
        this.element.classList.toggle("previewing-only", preview !== null && layout === "only");
        // Moving a page preview's frame in the page reloads it, so it is only moved when it changes.
        if (preview === null) {
            this.previewHost.replaceChildren();
        } else if (this.previewHost.firstElementChild !== preview.element) {
            this.previewHost.replaceChildren(preview.element);
        }
        preview?.setLayout(layout, this.element.closest(".workbench.mobile") === null);
        this.previewButton.hidden = tab === null || previewKindFor(tab.path, tab.session.languageId) === null;
        this.previewButton.classList.toggle("active", preview !== null);
        this.previewButton.setAttribute("aria-pressed", String(preview !== null));
    }

    // The active file's path inside the open folder, one segment per folder.
    private renderBreadcrumbs(): void {
        const path = this.active?.path ?? null;
        if (path === null) {
            this.breadcrumbs.replaceChildren();
            return;
        }
        const root = this.host.workspaceRoot();
        const segments = pathSegments(root === null ? path : relativePath(root, path));
        const parts: Node[] = [];
        segments.forEach((segment, index) => {
            if (index > 0) {
                parts.push(icon("chevronRight", "icon breadcrumb-separator"));
            }
            const isLast = index === segments.length - 1;
            parts.push(h("span", { className: `breadcrumb-segment${isLast ? " current" : ""}`, text: segment }));
        });
        this.breadcrumbs.replaceChildren(...parts);
        this.breadcrumbs.title = path;
    }

    private renderTab(tab: GroupTab, showFolder: boolean): void {
        const path = tab.path;
        const isActive = tab === this.active;
        const dirty = tab.type === "text" && tab.session.isDirty;
        tab.element.classList.toggle("active", isActive);
        tab.element.classList.toggle("dirty", dirty);
        tab.element.setAttribute("aria-selected", String(isActive));
        tab.element.title = tab.type === "viewer" ? `${path} (read-only)` : path;
        const close = h("button", { className: "editor-tab-close", title: "Close (Ctrl+W)", attrs: { type: "button", "aria-label": `Close ${basename(path)}` } }, icon("close"), icon("circle", "icon dirty-dot"));
        // The close button must not start a tab drag or activate the tab first.
        close.addEventListener("mousedown", (event) => event.stopPropagation());
        close.addEventListener("click", (event) => {
            event.stopPropagation();
            void this.closeTab(tab);
        });
        const languageId = tab.type === "text" ? tab.session.languageId : "plaintext";
        tab.element.replaceChildren(this.host.fileIcon(path, languageId), h("span", { className: "editor-tab-name", text: basename(path) }));
        if (showFolder) {
            tab.element.append(h("span", { className: "editor-tab-folder", text: basename(dirname(path)) }));
        }
        tab.element.append(close);
    }
}
