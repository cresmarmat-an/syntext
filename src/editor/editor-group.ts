import { EditorSelection, EditorState, Transaction, type ChangeSet, type Extension, type StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { Emitter } from "../core/emitter";
import { basename, dirname } from "../core/paths";
import { icon } from "../ui/icons";
import { h } from "../ui/dom";
import { logoMark } from "../ui/logo";
import type { DocumentManager } from "../workspace/document-manager";
import { peerEdit, type DocumentReplica, type DocumentSession } from "../workspace/document-session";
import { languageCompartment, wrapCompartment, wrapExtension } from "./editor-setup";

export type CloseDecision = "save" | "discard" | "cancel";

export interface EditorGroupHost {
    readonly documents: DocumentManager;
    baseExtensions(): Extension;
    buildLanguageSupport(session: DocumentSession): Promise<Extension>;
    fileIcon(path: string, languageId: string): Element;
    confirmClose(session: DocumentSession): Promise<CloseDecision>;
    reportError(message: string, error: unknown): void;
}

export interface OpenOptions {
    // Selection to apply once the file is shown, as document offsets.
    selection?: { anchor: number; head?: number };
    focus?: boolean;
}

// One open file inside a group. It is also a replica, so edits made elsewhere reach it.
class EditorTab implements DocumentReplica {
    stash: EditorState | null;
    scrollTop = 0;
    languageRequest = 0;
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

    applyPeerChanges(changes: ChangeSet): void {
        this.group.applyToTab(this, { changes, annotations: [peerEdit.of(true), Transaction.addToHistory.of(false)] });
    }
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
    private readonly tabStrip: HTMLElement;
    private readonly emptyState: HTMLElement;
    private tabs: EditorTab[] = [];
    private active: EditorTab | null = null;

    readonly onDidChangeActive = new Emitter<DocumentSession | null>();
    // Selection or text of the visible editor changed.
    readonly onDidChangeView = new Emitter<EditorView>();
    readonly onDidFocus = new Emitter<void>();
    readonly onDidBecomeEmpty = new Emitter<void>();

    constructor(private readonly host: EditorGroupHost) {
        this.tabStrip = h("div", { className: "editor-tabs", attrs: { role: "tablist" } });
        this.emptyState = h(
            "div",
            { className: "editor-empty" },
            logoMark("logo-mark editor-empty-mark"),
            h("div", { className: "editor-empty-text", text: "Open a file from the Files panel or Quick Open" }),
        );
        const viewHost = h("div", { className: "editor-host" });
        this.element = h("section", { className: "editor-group" }, this.tabStrip, viewHost, this.emptyState);
        this.view = new EditorView({
            parent: viewHost,
            state: EditorState.create({ doc: "" }),
            dispatchTransactions: (transactions, view) => this.handleTransactions(transactions, view),
        });
        this.view.contentDOM.addEventListener("focus", () => this.onDidFocus.emit());
        this.element.addEventListener("mousedown", () => this.onDidFocus.emit(), { capture: true });
        this.render();
    }

    get activeSession(): DocumentSession | null {
        return this.active?.session ?? null;
    }

    get sessions(): DocumentSession[] {
        return this.tabs.map((tab) => tab.session);
    }

    get isEmpty(): boolean {
        return this.tabs.length === 0;
    }

    open(session: DocumentSession, options: OpenOptions = {}): void {
        let tab = this.tabs.find((candidate) => candidate.session === session);
        if (tab === undefined) {
            tab = this.createTab(session);
            const insertAt = this.active === null ? this.tabs.length : this.tabs.indexOf(this.active) + 1;
            this.tabs.splice(insertAt, 0, tab);
        }
        this.activate(tab);
        if (options.selection !== undefined) {
            this.reveal(options.selection.anchor, options.selection.head ?? options.selection.anchor);
        }
        if (options.focus === true) {
            this.view.focus();
        }
    }

    reveal(anchor: number, head: number = anchor): void {
        const length = this.view.state.doc.length;
        const selection = EditorSelection.single(Math.min(anchor, length), Math.min(head, length));
        this.view.dispatch({ selection, effects: EditorView.scrollIntoView(selection.main, { y: "center" }) });
    }

    focus(): void {
        if (this.active !== null) {
            this.view.focus();
        }
    }

    async closeSession(session: DocumentSession): Promise<boolean> {
        const tab = this.tabs.find((candidate) => candidate.session === session);
        return tab === undefined ? true : this.closeTab(tab);
    }

    async closeActive(): Promise<boolean> {
        return this.active === null ? true : this.closeTab(this.active);
    }

    // Closes every tab, asking about unsaved files. Returns false if the user cancelled.
    async closeAll(): Promise<boolean> {
        for (const tab of [...this.tabs]) {
            if (!(await this.closeTab(tab))) {
                return false;
            }
        }
        return true;
    }

    setWordWrap(enabled: boolean): void {
        for (const tab of this.tabs) {
            this.applyToTab(tab, { effects: wrapCompartment.reconfigure(wrapExtension(enabled)) });
        }
    }

    dispose(): void {
        for (const tab of this.tabs) {
            this.releaseTab(tab);
        }
        this.tabs = [];
        this.active = null;
        this.view.destroy();
    }

    // Applies a change to a tab, whether it is on screen or waiting in the background.
    applyToTab(tab: EditorTab, spec: { changes?: ChangeSet; effects?: StateEffect<unknown>; annotations?: Array<ReturnType<typeof peerEdit.of>> }): void {
        if (tab === this.active) {
            this.view.dispatch(spec);
        } else if (tab.stash !== null) {
            tab.stash = tab.stash.update(spec).state;
        }
    }

    private createTab(session: DocumentSession): EditorTab {
        const state = EditorState.create({ doc: session.doc, extensions: this.host.baseExtensions() });
        const tab = new EditorTab(session, state, this);
        tab.element.addEventListener("mousedown", (event) => {
            if (event.button === 1) {
                event.preventDefault();
                void this.closeTab(tab);
            }
        });
        tab.element.addEventListener("click", () => {
            this.activate(tab);
            this.view.focus();
        });
        const dirtyListener = session.onDidChangeDirty.on(() => this.render());
        const languageListener = session.onDidChangeLanguage.on(() => this.loadLanguage(tab));
        tab.cleanups.push(
            () => dirtyListener.dispose(),
            () => languageListener.dispose(),
        );
        this.loadLanguage(tab);
        return tab;
    }

    private loadLanguage(tab: EditorTab): void {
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

    private activate(tab: EditorTab): void {
        if (tab === this.active) {
            this.render();
            return;
        }
        if (this.active !== null) {
            this.active.stash = this.view.state;
            this.active.scrollTop = this.view.scrollDOM.scrollTop;
        }
        const state = tab.stash;
        tab.stash = null;
        this.active = tab;
        if (state !== null) {
            this.view.setState(state);
        }
        const scrollTop = tab.scrollTop;
        requestAnimationFrame(() => {
            if (this.active === tab) {
                this.view.scrollDOM.scrollTop = scrollTop;
            }
        });
        this.render();
        this.onDidChangeActive.emit(tab.session);
    }

    private async closeTab(tab: EditorTab): Promise<boolean> {
        const session = tab.session;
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
        const index = this.tabs.indexOf(tab);
        if (index < 0) {
            return true;
        }
        this.tabs.splice(index, 1);
        this.releaseTab(tab);
        if (tab === this.active) {
            this.active = null;
            const next = this.tabs[Math.min(index, this.tabs.length - 1)];
            if (next !== undefined) {
                this.activate(next);
            } else {
                this.view.setState(EditorState.create({ doc: "" }));
                this.render();
                this.onDidChangeActive.emit(null);
                this.onDidBecomeEmpty.emit();
            }
        } else {
            this.render();
        }
        return true;
    }

    private releaseTab(tab: EditorTab): void {
        for (const cleanup of tab.cleanups) {
            cleanup();
        }
        this.host.documents.release(tab.session);
    }

    private handleTransactions(transactions: readonly Transaction[], view: EditorView): void {
        view.update(transactions);
        const tab = this.active;
        if (tab === null) {
            return;
        }
        for (const transaction of transactions) {
            if (transaction.docChanged && transaction.annotation(peerEdit) !== true) {
                tab.session.recordEdit(tab, transaction);
            }
        }
        if (transactions.some((transaction) => transaction.docChanged || transaction.selection !== undefined)) {
            this.onDidChangeView.emit(view);
        }
    }

    private render(): void {
        this.element.classList.toggle("is-empty", this.tabs.length === 0);
        const nameCounts = new Map<string, number>();
        for (const tab of this.tabs) {
            const name = basename(tab.session.path);
            nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
        }
        for (const tab of this.tabs) {
            this.renderTab(tab, (nameCounts.get(basename(tab.session.path)) ?? 0) > 1);
        }
        this.tabStrip.replaceChildren(...this.tabs.map((tab) => tab.element));
        this.active?.element.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    private renderTab(tab: EditorTab, showFolder: boolean): void {
        const session = tab.session;
        const isActive = tab === this.active;
        tab.element.classList.toggle("active", isActive);
        tab.element.classList.toggle("dirty", session.isDirty);
        tab.element.setAttribute("aria-selected", String(isActive));
        tab.element.title = session.path;
        const close = h("button", { className: "editor-tab-close", title: "Close", attrs: { type: "button", "aria-label": `Close ${basename(session.path)}` } }, icon("close"), icon("circle", "icon dirty-dot"));
        close.addEventListener("click", (event) => {
            event.stopPropagation();
            void this.closeTab(tab);
        });
        tab.element.replaceChildren(this.host.fileIcon(session.path, session.languageId), h("span", { className: "editor-tab-name", text: basename(session.path) }));
        if (showFolder) {
            tab.element.append(h("span", { className: "editor-tab-folder", text: basename(dirname(session.path)) }));
        }
        tab.element.append(close);
    }
}
