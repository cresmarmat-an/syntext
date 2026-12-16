import { resolveLocalReference } from "./local-reference";

// Files a page refers to, read on its behalf. Each gives null when the file cannot be used.
export interface PageResources {
    // An address the preview can load the file from (a picture, sound or video).
    fileUrl(path: string): Promise<string | null>;
    stylesheet(path: string): Promise<string | null>;
}

/*
    The rules every previewed page runs under, on top of the frame's sandbox: nothing loads
    from the network, and pictures, media, styles and fonts come only from the page itself or
    from local files Syntext read for it.
*/
export const PAGE_CONTENT_POLICY = "default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; font-src data:";

// Elements that load or run something other than the page's own markup and styles.
const REMOVED_ELEMENTS = "script, base, iframe, frame, frameset, object, embed, applet, portal, meta[http-equiv]";
const MEDIA_SOURCES = "img[src], video[src], audio[src], source[src], track[src], video[poster]";

/*
    Builds the document a page preview shows from the page's source. Scripts are taken out
    (the frame runs none anyway), stylesheets and media that live beside the page are read
    from disk so the page looks as it will when opened, and anything on the web is left
    unloaded.
*/
export async function buildPreviewPage(source: string, documentPath: string, workspaceRoot: string | null, resources: PageResources): Promise<Document> {
    const page = new DOMParser().parseFromString(source, "text/html");
    for (const element of page.querySelectorAll(REMOVED_ELEMENTS)) {
        element.remove();
    }
    for (const element of page.querySelectorAll("*")) {
        for (const name of element.getAttributeNames()) {
            if (name.toLowerCase().startsWith("on")) {
                element.removeAttribute(name);
            }
        }
        element.removeAttribute("srcset");
    }
    const resolve = (reference: string | null): string | null => (reference === null ? null : resolveLocalReference(documentPath, reference, workspaceRoot));

    const stylesheets = [...page.querySelectorAll<HTMLLinkElement>("link")].map(async (link) => {
        const isStylesheet = (link.getAttribute("rel") ?? "").toLowerCase().split(/\s+/).includes("stylesheet");
        const path = isStylesheet ? resolve(link.getAttribute("href")) : null;
        const text = path === null ? null : await resources.stylesheet(path);
        if (text === null) {
            link.remove();
            return;
        }
        const style = page.createElement("style");
        style.textContent = text;
        const media = link.getAttribute("media");
        if (media !== null) {
            style.setAttribute("media", media);
        }
        link.replaceWith(style);
    });
    const media = [...page.querySelectorAll(MEDIA_SOURCES)].map(async (element) => {
        const attribute = element.hasAttribute("poster") && !element.hasAttribute("src") ? "poster" : "src";
        const path = resolve(element.getAttribute(attribute));
        if (path === null) {
            return;
        }
        const url = await resources.fileUrl(path);
        if (url === null) {
            element.removeAttribute(attribute);
        } else {
            element.setAttribute(attribute, url);
        }
    });
    await Promise.all([...stylesheets, ...media]);

    const policy = page.createElement("meta");
    policy.setAttribute("http-equiv", "Content-Security-Policy");
    policy.setAttribute("content", PAGE_CONTENT_POLICY);
    page.head.prepend(policy);
    return page;
}
