import DOMPurify from "dompurify";
import { Marked, type Token } from "marked";

/*
    Marks each top-level block of the rendered page with the source line it starts on, so the
    preview can follow the editor's scroll position.
*/
export const LINE_ATTRIBUTE = "data-source-line";
// Headings get an anchor name instead of an id, so a heading can never clash with the app's own ids.
export const ANCHOR_ATTRIBUTE = "data-anchor";
// Image addresses wait here until the preview decides how to load them.
export const IMAGE_SOURCE_ATTRIBUTE = "data-image-source";

const markdown = new Marked({ gfm: true, breaks: false });

/*
    Turns Markdown into a sanitized fragment. HTML written in the Markdown is kept only where it
    is page content: no scripts, styles, frames, forms or event handlers. Images do not load
    here; their addresses sit in IMAGE_SOURCE_ATTRIBUTE for the caller to resolve.
*/
export function renderMarkdown(text: string): DocumentFragment {
    const tokens = markdown.lexer(text);
    const blocks: string[] = [];
    let line = 0;
    for (const token of tokens) {
        const html = renderBlock(token, tokens.links);
        if (html.trim().length > 0) {
            blocks.push(`<div class="md-block" ${LINE_ATTRIBUTE}="${line}">${html}</div>`);
        }
        line += countLineBreaks(token.raw);
    }
    const fragment = sanitize(blocks.join(""));
    addHeadingAnchors(fragment);
    return fragment;
}

function renderBlock(token: Token, links: ReturnType<typeof markdown.lexer>["links"]): string {
    const list = Object.assign([token], { links });
    return markdown.parser(list);
}

function countLineBreaks(raw: string): number {
    let count = 0;
    for (let index = raw.indexOf("\n"); index >= 0; index = raw.indexOf("\n", index + 1)) {
        count += 1;
    }
    return count;
}

let purifier: ReturnType<typeof DOMPurify> | null = null;

// One sanitizer for every render; it is made on first use because it needs a page to work in.
function markdownPurifier(): ReturnType<typeof DOMPurify> {
    if (purifier === null) {
        purifier = DOMPurify();
        purifier.addHook("afterSanitizeAttributes", (node) => {
            if (node instanceof Element && node.tagName === "IMG") {
                node.setAttribute(IMAGE_SOURCE_ATTRIBUTE, node.getAttribute("src") ?? "");
                node.removeAttribute("src");
                node.removeAttribute("srcset");
            }
        });
    }
    return purifier;
}

function sanitize(html: string): DocumentFragment {
    const fragment = markdownPurifier().sanitize(html, {
        RETURN_DOM_FRAGMENT: true,
        FORBID_TAGS: ["style", "form", "button", "textarea", "select", "iframe", "object", "embed", "link", "meta", "base"],
        FORBID_ATTR: ["style", "id", "name"],
        ADD_ATTR: [LINE_ATTRIBUTE],
    });
    return fragment ?? document.createDocumentFragment();
}

// Gives each heading an anchor name the way code hosts do, so links like "#install" work.
function addHeadingAnchors(fragment: DocumentFragment): void {
    const used = new Map<string, number>();
    for (const heading of fragment.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
        const base = slugify(heading.textContent ?? "");
        const seen = used.get(base) ?? 0;
        used.set(base, seen + 1);
        heading.setAttribute(ANCHOR_ATTRIBUTE, seen === 0 ? base : `${base}-${seen}`);
    }
}

export function slugify(text: string): string {
    return text
        .trim()
        .toLowerCase()
        .replace(/[^\p{Letter}\p{Number}\s_-]/gu, "")
        .replace(/\s/g, "-");
}
