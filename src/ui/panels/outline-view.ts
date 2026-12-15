import { DisposableStore } from "../../core/emitter";
import { fuzzyMatch } from "../../core/fuzzy";
import type { DocumentSymbol, SymbolKind } from "../../core/symbols";
import type { EditorArea } from "../../editor/editor-area";
import { openLocation } from "../../editor/navigation";
import type { SymbolService } from "../../editor/symbol-service";
import type { DocumentManager } from "../../workspace/document-manager";
import type { DocumentSession } from "../../workspace/document-session";
import { h } from "../dom";
import { highlightText } from "../highlight";
import { icon, type IconName } from "../icons";

export interface OutlineDependencies {
    editors: EditorArea;
    documents: DocumentManager;
    symbols: SymbolService;
    reportError(message: string, error: unknown): void;
}

export const SYMBOL_ICONS: Readonly<Record<SymbolKind, IconName>> = {
    function: "symbolFunction",
    class: "symbolClass",
    type: "symbolType",
    module: "symbolModule",
    heading: "symbolHeading",
};

const REFRESH_DELAY_MS = 400;

// Declarations in the active file (functions, classes, types, headings) as found by its grammar.
export class OutlineView {
    readonly title = "Outline";
    readonly actions: readonly HTMLElement[] = [];
    readonly element: HTMLElement;
    private readonly filterInput: HTMLInputElement;
    private readonly list: HTMLElement;
    private readonly disposables = new DisposableStore();
    // Listeners on the tracked file; replaced on every switch so none outlive their file.
    private sessionListener = new DisposableStore();
    private session: DocumentSession | null = null;
    private symbols: DocumentSymbol[] = [];
    private refreshTimer: ReturnType<typeof setTimeout> | null = null;
    private request = 0;
    private visible = false;

    constructor(private readonly deps: OutlineDependencies) {
        this.filterInput = h("input", { className: "panel-filter-input", attrs: { type: "text", placeholder: "Filter symbols", spellcheck: "false", "aria-label": "Filter symbols" } });
        this.list = h("div", { className: "outline-list", attrs: { role: "tree" } });
        this.element = h("div", { className: "outline-view" }, h("div", { className: "panel-toolbar" }, h("div", { className: "panel-filter" }, icon("search", "icon muted"), this.filterInput)), this.list);
        this.filterInput.addEventListener("input", () => this.render());
        this.disposables.add(deps.editors.onDidChangeActiveEditor.on((active) => this.track(active?.session ?? null)));
        this.track(deps.editors.activeEditor?.session ?? null);
    }

    // Symbols are only computed while the outline is on screen.
    setVisible(visible: boolean): void {
        this.visible = visible;
        if (visible) {
            void this.refresh();
        }
    }

    focus(): void {
        this.filterInput.focus();
    }

    dispose(): void {
        this.sessionListener.dispose();
        this.disposables.dispose();
    }

    private track(session: DocumentSession | null): void {
        if (session === this.session) {
            return;
        }
        this.sessionListener.dispose();
        this.sessionListener = new DisposableStore();
        this.session = session;
        if (session !== null) {
            this.sessionListener.add(session.onDidChangeContent.on(() => this.scheduleRefresh()));
            this.sessionListener.add(session.onDidChangeLanguage.on(() => this.scheduleRefresh()));
        }
        void this.refresh();
    }

    private scheduleRefresh(): void {
        if (this.refreshTimer !== null) {
            clearTimeout(this.refreshTimer);
        }
        this.refreshTimer = setTimeout(() => {
            this.refreshTimer = null;
            void this.refresh();
        }, REFRESH_DELAY_MS);
    }

    private async refresh(): Promise<void> {
        const session = this.session;
        const request = ++this.request;
        if (session === null) {
            this.symbols = [];
            this.render();
            return;
        }
        if (!this.visible) {
            return;
        }
        try {
            const symbols = await this.deps.symbols.symbolsFor(session);
            if (request === this.request) {
                this.symbols = symbols;
                this.render();
            }
        } catch (error: unknown) {
            this.deps.reportError("Could not read symbols", error);
        }
    }

    private render(): void {
        if (this.session === null) {
            this.list.replaceChildren(h("div", { className: "panel-empty", text: "Open a file to see its outline" }));
            return;
        }
        const query = this.filterInput.value.trim();
        const rows: HTMLElement[] = [];
        for (const symbol of this.symbols) {
            const match = query.length === 0 ? { positions: [] } : fuzzyMatch(query, symbol.name);
            if (match !== null) {
                rows.push(this.renderSymbol(symbol, match.positions));
            }
        }
        this.list.replaceChildren(...(rows.length > 0 ? rows : [h("div", { className: "panel-empty", text: query.length > 0 ? "No matching symbols" : "No symbols found" })]));
    }

    private renderSymbol(symbol: DocumentSymbol, positions: readonly number[]): HTMLElement {
        const row = h(
            "div",
            { className: `outline-row kind-${symbol.kind}`, attrs: { role: "treeitem" } },
            icon(SYMBOL_ICONS[symbol.kind], "icon symbol-icon"),
            h("span", { className: "tree-label" }, ...highlightText(symbol.name, positions)),
            h("span", { className: "tree-detail", text: String(symbol.line) }),
        );
        row.addEventListener("click", () => {
            const session = this.session;
            if (session !== null) {
                void openLocation(this.deps.editors, this.deps.documents, { path: session.path, line: symbol.line, column: symbol.column, length: symbol.name.length }).catch(
                    (error: unknown) => this.deps.reportError("Could not reveal symbol", error),
                );
            }
        });
        return row;
    }
}
