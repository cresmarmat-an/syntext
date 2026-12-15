import DOMPurify from "dompurify";
import mammoth from "mammoth";
import { h } from "../ui/dom";
import { viewerToolbar, type FileViewer, type ViewerSource } from "./viewer";
import { clampZoom, formatZoom, stepZoom } from "./zoom";

// Word's zoom tops out lower than a picture's: past this the page no longer fits any screen.
const MAX_DOCUMENT_ZOOM = 3;

/*
    Shows a Word document (.docx) as a read-only page. mammoth turns the document's content
    into plain HTML: headings, paragraphs, lists, tables, links and pictures, without Word's
    exact layout. The HTML is sanitized before it is shown, and links only move within the
    document, so a document cannot run code or send Syntext to a web page.
*/
export function createDocxViewer(source: ViewerSource): FileViewer {
    const status = h("span", { className: "viewer-status", text: "Opening" });
    const page = h("article", { className: "docx-page" });
    const scroller = h("div", { className: "viewer-scroll docx-scroll" }, page);
    let zoom = 1;
    let disposed = false;

    const setZoom = (next: number): void => {
        zoom = Math.min(MAX_DOCUMENT_ZOOM, clampZoom(next));
        page.style.setProperty("zoom", String(zoom));
        status.textContent = `Read-only preview · ${formatZoom(zoom)}`;
    };
    scroller.addEventListener(
        "wheel",
        (event) => {
            if (event.ctrlKey || event.metaKey) {
                event.preventDefault();
                setZoom(stepZoom(zoom, event.deltaY < 0 ? 1 : -1));
            }
        },
        { passive: false },
    );
    page.addEventListener("click", (event) => followInternalLink(event, page));

    // mammoth reads an ArrayBuffer, so it gets the file's own range of bytes.
    const bytes = source.bytes;
    const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    mammoth.convertToHtml({ arrayBuffer }, { externalFileAccess: false }).then(
        (result) => {
            if (disposed) {
                return;
            }
            page.replaceChildren(sanitizedFragment(result.value));
            if (page.childElementCount === 0) {
                page.append(h("p", { className: "docx-empty", text: "This document has no text." }));
            }
            setZoom(zoom);
        },
        (error: unknown) => {
            if (disposed) {
                return;
            }
            status.textContent = "";
            const detail = error instanceof Error ? error.message : String(error);
            scroller.replaceChildren(h("div", { className: "viewer-message", text: `This document could not be opened. Only .docx files from Word 2007 and later can be shown. ${detail}` }));
        },
    );

    const toolbar = viewerToolbar(status, [
        { icon: "zoomOut", label: "Zoom Out", run: () => setZoom(stepZoom(zoom, -1)) },
        { icon: "zoomIn", label: "Zoom In", run: () => setZoom(stepZoom(zoom, 1)) },
        { icon: "actualSize", label: "Actual Size", run: () => setZoom(1) },
    ]);
    return {
        element: h("div", { className: "viewer docx-viewer" }, toolbar, scroller),
        zoom: (step) => setZoom(step === 0 ? 1 : stepZoom(zoom, step)),
        dispose: () => {
            disposed = true;
            page.replaceChildren();
        },
    };
}

// Keeps only document markup: no scripts, styles, frames or forms, and links within the document.
function sanitizedFragment(html: string): DocumentFragment {
    const purifier = DOMPurify();
    purifier.addHook("afterSanitizeAttributes", (node) => {
        if (node instanceof Element && node.hasAttribute("href") && !(node.getAttribute("href") ?? "").startsWith("#")) {
            node.setAttribute("title", node.getAttribute("href") ?? "");
            node.removeAttribute("href");
        }
    });
    const fragment = purifier.sanitize(html, {
        RETURN_DOM_FRAGMENT: true,
        FORBID_TAGS: ["style", "form", "input", "button", "iframe", "object", "embed"],
        FORBID_ATTR: ["style"],
        // Pictures come from inside the document as data: URIs; nothing is loaded from elsewhere.
        ALLOWED_URI_REGEXP: /^(?:#|data:image\/(?:png|jpeg|gif|bmp|webp|x-emf|x-wmf);)/i,
    });
    return fragment ?? document.createDocumentFragment();
}

// Footnote and bookmark links scroll to their target inside the page.
function followInternalLink(event: MouseEvent, page: HTMLElement): void {
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (link === null) {
        return;
    }
    event.preventDefault();
    const href = link.getAttribute("href");
    if (href === null || !href.startsWith("#") || href.length < 2) {
        return;
    }
    const target = page.querySelector(`[id="${CSS.escape(href.slice(1))}"], [name="${CSS.escape(href.slice(1))}"]`);
    target?.scrollIntoView({ block: "start" });
}
