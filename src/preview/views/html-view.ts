import { h } from "../../ui/dom";
import { buildPreviewPage } from "../html-page";
import { resolveLocalReference } from "../local-reference";
import type { PreviewContext, PreviewView } from "./preview-view";

/*
    A web page drawn in a sandboxed frame. The sandbox lets Syntext reach into the frame to
    update it in place (so the page keeps its scroll position while you type) but runs no
    scripts, submits no forms and opens no windows. Clicking a link to another local page
    opens that file; other links do nothing.
*/
export function createHtmlView(context: PreviewContext): PreviewView {
    const frame = h("iframe", { className: "preview-frame", attrs: { sandbox: "allow-same-origin", title: "Page preview", referrerpolicy: "no-referrer" } });
    const element = h("div", { className: "preview-frame-host" }, frame);
    let renderCount = 0;
    let latest: Document | null = null;
    // The frame's document, once its first load finished; detaching the frame resets it.
    let shown: Document | null = null;

    const show = (page: Document): void => {
        const target = frame.contentDocument;
        if (target === null || target !== shown) {
            // Not loaded yet, or reloaded after the tab came back: the load handler shows `latest`.
            return;
        }
        const scroller = target.scrollingElement;
        const top = scroller?.scrollTop ?? 0;
        const left = scroller?.scrollLeft ?? 0;
        target.documentElement.replaceWith(target.importNode(page.documentElement, true));
        target.scrollingElement?.scrollTo(left, top);
    };
    frame.addEventListener("load", () => {
        const target = frame.contentDocument;
        if (target === null) {
            return;
        }
        shown = target;
        target.addEventListener("click", (event) => followLink(event, target, context), true);
        if (latest !== null) {
            show(latest);
        }
    });
    frame.srcdoc = "<!DOCTYPE html><html><head></head><body></body></html>";

    return {
        element,
        async render(text) {
            const render = ++renderCount;
            const page = await buildPreviewPage(text, context.path(), context.workspaceRoot(), {
                fileUrl: (path) => context.fileUrl(path),
                stylesheet: (path) => context.readText(path),
            });
            if (render === renderCount) {
                latest = page;
                show(page);
            }
            const title = page.title.trim();
            return title.length > 0 ? title : "Scripts do not run in the preview";
        },
        dispose() {
            renderCount += 1;
            latest = null;
            frame.remove();
        },
    };
}

function followLink(event: MouseEvent, page: Document, context: PreviewContext): void {
    const link = event.target instanceof Element ? event.target.closest("a[href], area[href]") : null;
    if (link === null) {
        return;
    }
    event.preventDefault();
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
        const name = href.slice(1);
        const target = name.length === 0 ? page.body : (page.getElementById(name) ?? page.getElementsByName(name)[0]);
        target?.scrollIntoView({ block: "start" });
        return;
    }
    const path = resolveLocalReference(context.path(), href, context.workspaceRoot());
    if (path !== null) {
        context.openFile(path);
    }
}
