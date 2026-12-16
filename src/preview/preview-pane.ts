import { h, iconButton } from "../ui/dom";
import { icon } from "../ui/icons";
import { blobUrl } from "../viewers/viewer";
import { mimeTypeFor } from "../viewers/viewer-kinds";
import { extname } from "../core/paths";
import { previewTitle, type PreviewKind } from "./preview-kinds";
import { createHtmlView } from "./views/html-view";
import { createJsonView } from "./views/json-view";
import { createMarkdownView } from "./views/markdown-view";
import type { PreviewContext, PreviewView } from "./views/preview-view";
import { createSvgView } from "./views/svg-view";
import { createTableView } from "./views/table-view";

// The editor's text, read only when the preview draws. CodeMirror's Text fits this shape.
export interface PreviewSource {
    readonly length: number;
    toString(): string;
}

// Where the preview sits: beside the editor, or in its place (the only choice on a phone).
export type PreviewLayout = "side" | "only";

// What the preview needs from the app around it.
export interface PreviewHost {
    readBytes(path: string): Promise<Uint8Array>;
    // A file's text: the unsaved text of an open editor, else the file on disk.
    readText(path: string): Promise<string>;
    workspaceRoot(): string | null;
    openFile(path: string): void;
}

export interface PreviewPaneOptions {
    kind: PreviewKind;
    host: PreviewHost;
    path(): string;
    languageId(): string;
    reveal(line: number, column: number): void;
    toggleLayout(): void;
    close(): void;
}

// Text up to this size redraws soon after typing stops; larger files wait longer between redraws.
const LARGE_TEXT_LENGTH = 200_000;
const REDRAW_DELAY_MS = 120;
const LARGE_REDRAW_DELAY_MS = 450;
// Local files larger than this are not loaded into a preview.
const MAX_LINKED_FILE_BYTES = 25 * 1024 * 1024;
const EXTRA_MIME_TYPES: Readonly<Record<string, string>> = { svg: "image/svg+xml" };

/*
    The rendered view beside (or instead of) a text editor: a toolbar with the preview's name
    and status, and the view for the file's kind. It redraws shortly after the text changes,
    reading the text only when it draws, so fast typing in a large file stays smooth.
*/
export class PreviewPane {
    readonly element: HTMLElement;
    private readonly view: PreviewView;
    private readonly status = h("span", { className: "viewer-status" });
    private readonly layoutButton: HTMLButtonElement;
    private readonly fileUrls = new Map<string, Promise<string | null>>();
    private pending: PreviewSource | null = null;
    private lastSource: PreviewSource | null = null;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private drawing = false;
    private disposed = false;

    constructor(private readonly options: PreviewPaneOptions) {
        const context: PreviewContext = {
            path: () => options.path(),
            languageId: () => options.languageId(),
            workspaceRoot: () => options.host.workspaceRoot(),
            fileUrl: (path) => this.fileUrl(path),
            readText: (path) => options.host.readText(path).catch(() => null),
            openFile: (path) => options.host.openFile(path),
            reveal: (line, column) => options.reveal(line, column),
        };
        this.view = createView(options.kind, context);
        this.layoutButton = iconButton({ icon: icon("maximizePanel"), label: "Show Preview Only", onClick: () => options.toggleLayout() });
        const actions = h(
            "div",
            { className: "viewer-toolbar-actions" },
            iconButton({ icon: icon("refresh"), label: "Reload Preview", onClick: () => this.refresh() }),
            this.layoutButton,
            iconButton({ icon: icon("close"), label: "Close Preview", onClick: () => options.close() }),
        );
        const toolbar = h("div", { className: "viewer-toolbar preview-toolbar" }, this.status, actions);
        this.element = h("div", { className: `preview-pane preview-pane-${options.kind}` }, toolbar, this.view.element);
        this.setStatus("");
    }

    get kind(): PreviewKind {
        return this.options.kind;
    }

    /*
        Takes the editor's current text. The first text draws at once; later ones wait for a
        pause in typing. `source` is turned into a string only when it is drawn.
    */
    update(source: PreviewSource): void {
        if (this.disposed) {
            return;
        }
        this.pending = source;
        if (this.lastSource === null) {
            void this.draw();
            return;
        }
        if (this.timer !== null) {
            clearTimeout(this.timer);
        }
        this.timer = setTimeout(() => {
            this.timer = null;
            void this.draw();
        }, source.length > LARGE_TEXT_LENGTH ? LARGE_REDRAW_DELAY_MS : REDRAW_DELAY_MS);
    }

    // Shows the layout button's next choice. Phones have no room for side by side, so it is hidden there.
    setLayout(layout: PreviewLayout, canShowBeside: boolean): void {
        this.layoutButton.hidden = !canShowBeside;
        const label = layout === "side" ? "Show Preview Only" : "Show Editor Beside";
        this.layoutButton.replaceChildren(icon(layout === "side" ? "maximizePanel" : "split"));
        this.layoutButton.title = label;
        this.layoutButton.setAttribute("aria-label", label);
    }

    scrollToLine(line: number): void {
        this.view.scrollToLine?.(line);
    }

    // Reads linked pictures and stylesheets again and redraws.
    refresh(): void {
        this.releaseFileUrls();
        if (this.lastSource !== null && this.pending === null) {
            this.pending = this.lastSource;
        }
        void this.draw();
    }

    dispose(): void {
        this.disposed = true;
        if (this.timer !== null) {
            clearTimeout(this.timer);
        }
        this.view.dispose();
        this.releaseFileUrls();
        this.element.remove();
    }

    private async draw(): Promise<void> {
        if (this.drawing || this.disposed) {
            // The running draw picks up the newest text when it finishes.
            return;
        }
        this.drawing = true;
        try {
            while (this.pending !== null && !this.disposed) {
                const source = this.pending;
                this.pending = null;
                this.lastSource = source;
                try {
                    this.setStatus(await this.view.render(source.toString()));
                } catch (error: unknown) {
                    this.setStatus(`Could not draw the preview: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
        } finally {
            this.drawing = false;
        }
    }

    private setStatus(detail: string): void {
        const title = previewTitle(this.options.kind);
        this.status.textContent = detail.length > 0 ? `${title} · ${detail}` : title;
        this.status.title = this.status.textContent;
    }

    private fileUrl(path: string): Promise<string | null> {
        let url = this.fileUrls.get(path);
        if (url === undefined) {
            url = this.options.host.readBytes(path).then(
                (bytes) => {
                    if (this.disposed || bytes.byteLength > MAX_LINKED_FILE_BYTES) {
                        return null;
                    }
                    const extension = extname(path).slice(1).toLowerCase();
                    return blobUrl(bytes, EXTRA_MIME_TYPES[extension] ?? mimeTypeFor(path));
                },
                () => null,
            );
            this.fileUrls.set(path, url);
        }
        return url;
    }

    private releaseFileUrls(): void {
        for (const url of this.fileUrls.values()) {
            void url.then((value) => {
                if (value !== null) {
                    URL.revokeObjectURL(value);
                }
            });
        }
        this.fileUrls.clear();
    }
}

function createView(kind: PreviewKind, context: PreviewContext): PreviewView {
    switch (kind) {
        case "markdown":
            return createMarkdownView(context);
        case "html":
            return createHtmlView(context);
        case "svg":
            return createSvgView(context);
        case "csv":
        case "tsv":
            return createTableView(kind);
        case "json":
            return createJsonView(context);
    }
}
