import { GlobalWorkerOptions, PasswordResponses, TextLayer, getDocument, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { basename } from "../core/paths";
import { h } from "../ui/dom";
import { showPrompt } from "../ui/modal";
import { viewerToolbar, type FileViewer, type ViewerSource, type ZoomStep } from "./viewer";
import { clampZoom, formatZoom, stepZoom } from "./zoom";

/*
    pdf.js uses the legacy build so older Android WebViews and WebKitGTK releases can run it.
    Its fonts, character maps and decoders are copied next to the app by the pdfjs-assets
    plugin in vite.config.ts and fetched from there on demand.
*/
GlobalWorkerOptions.workerSrc = workerUrl;
const ASSET_BASE = new URL("pdfjs/", document.baseURI).href;

// Gap between pages and around them, in CSS pixels.
const PAGE_GAP_PX = 16;
// Fit to width never enlarges a page past this, so a wide window does not blow up the text.
const MAX_FIT_ZOOM = 2;
// Canvases bigger than this are drawn at a lower resolution, since webviews refuse huge canvases.
const MAX_CANVAS_PIXELS = 16_777_216;
// Pages this far outside the visible area, in viewport heights, are drawn early or freed.
const RENDER_MARGIN = "150% 0px";

interface PageSlot {
    readonly number: number;
    readonly element: HTMLElement;
    // Size at zoom 1, known once the page loads; until then the first page's size is used.
    width: number;
    height: number;
    page: PDFPageProxy | null;
    renderTask: RenderTask | null;
    textLayer: TextLayer | null;
    // Zoom the current canvas was drawn at, or null when nothing is drawn.
    renderedZoom: number | null;
    visible: boolean;
}

/*
    Shows a PDF as a column of pages, drawn only while they are near the visible area. Text
    can be selected and copied. Zoom with the buttons or Ctrl+wheel; Fit Width follows the tab.
*/
export function createPdfViewer(source: ViewerSource): FileViewer {
    return new PdfViewer(source);
}

class PdfViewer implements FileViewer {
    readonly element: HTMLElement;
    private readonly status = h("span", { className: "viewer-status", text: "Opening" });
    private readonly scroller = h("div", { className: "viewer-scroll pdf-scroll" });
    private readonly pagesHost = h("div", { className: "pdf-pages" });
    private readonly observer: IntersectionObserver;
    private readonly resize: ResizeObserver;
    private document: PDFDocumentProxy | null = null;
    private slots: PageSlot[] = [];
    private scale = 1;
    private fitWidth = true;
    private disposed = false;
    private readonly destroyLoading: () => Promise<void>;

    constructor(source: ViewerSource) {
        this.scroller.append(this.pagesHost);
        this.element = h(
            "div",
            { className: "viewer pdf-viewer" },
            viewerToolbar(this.status, [
                { icon: "zoomOut", label: "Zoom Out", run: () => this.setZoom(stepZoom(this.scale, -1)) },
                { icon: "zoomIn", label: "Zoom In", run: () => this.setZoom(stepZoom(this.scale, 1)) },
                { icon: "actualSize", label: "Actual Size", run: () => this.setZoom(1) },
                { icon: "fitPage", label: "Fit Width", run: () => this.fit() },
            ]),
            this.scroller,
        );
        this.observer = new IntersectionObserver((entries) => this.handleIntersections(entries), { root: this.scroller, rootMargin: RENDER_MARGIN });
        // A tab in the background has no size, so only a visible viewer refits its pages.
        this.resize = new ResizeObserver(() => {
            if (this.fitWidth && this.slots.length > 0 && this.scroller.clientWidth > 0) {
                this.relayout();
            }
        });
        this.resize.observe(this.scroller);
        this.scroller.addEventListener("scroll", () => this.updateStatus(), { passive: true });
        this.scroller.addEventListener(
            "wheel",
            (event) => {
                if (event.ctrlKey || event.metaKey) {
                    event.preventDefault();
                    this.setZoom(stepZoom(this.scale, event.deltaY < 0 ? 1 : -1));
                }
            },
            { passive: false },
        );

        // pdf.js moves the buffer to its worker, so it gets a copy and the caller keeps the original.
        const task = getDocument({
            data: source.bytes.slice(),
            cMapUrl: `${ASSET_BASE}cmaps/`,
            iccUrl: `${ASSET_BASE}iccs/`,
            standardFontDataUrl: `${ASSET_BASE}standard_fonts/`,
            wasmUrl: `${ASSET_BASE}wasm/`,
            // The page fetches these files itself: workers cannot always reach the app's own scheme.
            useWorkerFetch: false,
        });
        task.onPassword = (supply: (password: string) => void, reason: number) => void this.askPassword(source.path, reason, supply, () => void task.destroy());
        this.destroyLoading = () => task.destroy();
        task.promise.then(
            (pdf) => this.show(pdf),
            (error: unknown) => this.fail(error),
        );
    }

    zoom(step: ZoomStep): void {
        this.setZoom(step === 0 ? 1 : stepZoom(this.scale, step));
    }

    dispose(): void {
        this.disposed = true;
        this.observer.disconnect();
        this.resize.disconnect();
        for (const slot of this.slots) {
            this.clear(slot);
        }
        this.slots = [];
        void this.destroyLoading();
        this.document = null;
    }

    private async askPassword(path: string, reason: number, supply: (password: string) => void, cancel: () => void): Promise<void> {
        const retry = reason === PasswordResponses.INCORRECT_PASSWORD;
        const password = await showPrompt({
            title: retry ? `Wrong password for ${basename(path)}. Try again.` : `${basename(path)} is protected with a password`,
            placeholder: "Password",
            confirmLabel: "Open",
            secret: true,
        });
        if (this.disposed) {
            return;
        }
        if (password === null) {
            this.status.textContent = "";
            this.showMessage("This PDF needs its password to open.");
            cancel();
            return;
        }
        supply(password);
    }

    private async show(pdf: PDFDocumentProxy): Promise<void> {
        if (this.disposed) {
            void pdf.loadingTask.destroy();
            return;
        }
        this.document = pdf;
        const first = await pdf.getPage(1);
        if (this.disposed) {
            return;
        }
        const size = first.getViewport({ scale: 1 });
        this.slots = Array.from({ length: pdf.numPages }, (_unused, index) => {
            const element = h("div", { className: "pdf-page", dataset: { page: String(index + 1) }, attrs: { "aria-label": `Page ${index + 1}` } });
            return { number: index + 1, element, width: size.width, height: size.height, page: index === 0 ? first : null, renderTask: null, textLayer: null, renderedZoom: null, visible: false };
        });
        this.pagesHost.replaceChildren(...this.slots.map((slot) => slot.element));
        this.relayout();
        for (const slot of this.slots) {
            this.observer.observe(slot.element);
        }
    }

    private fail(error: unknown): void {
        if (this.disposed) {
            return;
        }
        // A cancelled password prompt has already said what happened.
        if (error instanceof Error && error.name === "PasswordException") {
            return;
        }
        this.status.textContent = "";
        const detail = error instanceof Error ? error.message : String(error);
        this.showMessage(`This PDF could not be opened: ${detail}`);
    }

    private showMessage(text: string): void {
        this.scroller.replaceChildren(h("div", { className: "viewer-message", text }));
    }

    private fit(): void {
        this.fitWidth = true;
        this.relayout();
    }

    private setZoom(zoom: number): void {
        if (this.slots.length === 0) {
            return;
        }
        this.fitWidth = false;
        this.applyZoom(clampZoom(zoom));
    }

    private relayout(): void {
        if (this.fitWidth) {
            const widest = Math.max(...this.slots.map((slot) => slot.width));
            const available = this.scroller.clientWidth - PAGE_GAP_PX * 2;
            this.applyZoom(clampZoom(Math.min(MAX_FIT_ZOOM, available / widest)));
        } else {
            this.applyZoom(this.scale);
        }
    }

    // Resizes every page for the zoom and keeps the same spot of the document in view.
    private applyZoom(zoom: number): void {
        const scrollHeight = this.scroller.scrollHeight;
        const anchor = scrollHeight > 0 ? this.scroller.scrollTop / scrollHeight : 0;
        this.scale = zoom;
        for (const slot of this.slots) {
            this.sizeSlot(slot);
        }
        this.scroller.scrollTop = anchor * this.scroller.scrollHeight;
        for (const slot of this.slots) {
            if (slot.visible && slot.renderedZoom !== zoom) {
                void this.render(slot);
            }
        }
        this.updateStatus();
    }

    private sizeSlot(slot: PageSlot): void {
        slot.element.style.width = `${Math.floor(slot.width * this.scale)}px`;
        slot.element.style.height = `${Math.floor(slot.height * this.scale)}px`;
    }

    private handleIntersections(entries: readonly IntersectionObserverEntry[]): void {
        for (const entry of entries) {
            const slot = this.slots[Number((entry.target as HTMLElement).dataset.page) - 1];
            if (slot === undefined) {
                continue;
            }
            slot.visible = entry.isIntersecting;
            if (slot.visible && slot.renderedZoom !== this.scale) {
                void this.render(slot);
            } else if (!slot.visible) {
                // Far-away pages give their canvas memory back; they draw again when scrolled to.
                this.clear(slot);
            }
        }
    }

    private async render(slot: PageSlot): Promise<void> {
        const pdf = this.document;
        if (pdf === null || this.disposed) {
            return;
        }
        const zoom = this.scale;
        try {
            slot.page ??= await pdf.getPage(slot.number);
            const page = slot.page;
            const natural = page.getViewport({ scale: 1 });
            if (natural.width !== slot.width || natural.height !== slot.height) {
                slot.width = natural.width;
                slot.height = natural.height;
                this.sizeSlot(slot);
            }
            // The zoom or the page's visibility changed while it loaded.
            if (zoom !== this.scale || !slot.visible || this.disposed) {
                return;
            }
            this.clear(slot);
            const viewport = page.getViewport({ scale: zoom });
            const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height)));
            const canvas = h("canvas", { className: "pdf-canvas" });
            canvas.width = Math.floor(viewport.width * ratio);
            canvas.height = Math.floor(viewport.height * ratio);
            const textHost = h("div", { className: "textLayer" });
            slot.element.style.setProperty("--scale-factor", String(zoom));
            slot.element.style.setProperty("--total-scale-factor", String(zoom));
            slot.element.replaceChildren(canvas, textHost);
            slot.renderedZoom = zoom;
            const task = page.render({ canvas, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] });
            slot.renderTask = task;
            await task.promise;
            slot.renderTask = null;
            const textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container: textHost, viewport });
            slot.textLayer = textLayer;
            await textLayer.render();
        } catch (error: unknown) {
            // A render cancelled by zooming or scrolling away is expected.
            if (error instanceof Error && error.name === "RenderingCancelledException") {
                return;
            }
            if (!this.disposed) {
                console.warn(`Page ${slot.number} could not be drawn.`, error);
                slot.element.replaceChildren(h("div", { className: "viewer-message", text: `Page ${slot.number} could not be drawn.` }));
            }
        }
    }

    private clear(slot: PageSlot): void {
        slot.renderTask?.cancel();
        slot.renderTask = null;
        slot.textLayer?.cancel();
        slot.textLayer = null;
        slot.renderedZoom = null;
        slot.element.replaceChildren();
    }

    // The page whose area holds the middle of the view counts as the current page.
    private updateStatus(): void {
        if (this.slots.length === 0) {
            return;
        }
        const middle = this.scroller.scrollTop + this.scroller.clientHeight / 2;
        const current = this.slots.find((slot) => slot.element.offsetTop + slot.element.offsetHeight + PAGE_GAP_PX / 2 >= middle) ?? this.slots[this.slots.length - 1];
        this.status.textContent = `Page ${current?.number ?? 1} of ${this.slots.length} · ${formatZoom(this.scale)}`;
    }
}
