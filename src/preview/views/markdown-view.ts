import { h } from "../../ui/dom";
import { resolveLocalReference } from "../local-reference";
import { ANCHOR_ATTRIBUTE, IMAGE_SOURCE_ATTRIBUTE, LINE_ATTRIBUTE, renderMarkdown } from "../markdown-render";
import type { PreviewContext, PreviewView } from "./preview-view";

const WEB_ADDRESS = /^https?:/i;

/*
    Markdown drawn as a page. Pictures stored beside the file show; pictures on the web are
    not fetched and show their description instead. Links to other local files open them in
    the editor, links to headings scroll, and web links do nothing but show their address.
*/
export function createMarkdownView(context: PreviewContext): PreviewView {
    const article = h("article", { className: "preview-markdown" });
    const element = h("div", { className: "preview-scroll" }, article);
    let renderCount = 0;
    // Lines in the text last drawn, so the last block knows where it ends.
    let lineCount = 1;

    article.addEventListener("click", (event) => {
        const link = event.target instanceof Element ? event.target.closest("a") : null;
        if (link === null) {
            return;
        }
        event.preventDefault();
        const href = link.getAttribute("href") ?? "";
        if (href.startsWith("#")) {
            scrollToAnchor(article, href.slice(1));
            return;
        }
        const path = resolveLocalReference(context.path(), href, context.workspaceRoot());
        if (path !== null) {
            context.openFile(path);
        }
    });

    return {
        element,
        async render(text) {
            const render = ++renderCount;
            lineCount = text.split("\n").length;
            const fragment = renderMarkdown(text);
            for (const link of fragment.querySelectorAll("a[href]")) {
                const href = link.getAttribute("href") ?? "";
                if (WEB_ADDRESS.test(href)) {
                    link.setAttribute("title", href);
                }
            }
            await Promise.all([...fragment.querySelectorAll<HTMLImageElement>(`img[${IMAGE_SOURCE_ATTRIBUTE}]`)].map((image) => loadImage(image, context)));
            if (render === renderCount) {
                article.replaceChildren(fragment);
            }
            // Descriptions standing in for pictures are not part of the writing.
            const placeholders = [...article.querySelectorAll(".preview-missing-image")].reduce((total, placeholder) => total + countWords(placeholder.textContent ?? ""), 0);
            const words = countWords(article.textContent ?? "") - placeholders;
            return `${words.toLocaleString()} ${words === 1 ? "word" : "words"}`;
        },
        scrollToLine(line) {
            scrollToSourceLine(element, article, line, lineCount);
        },
        dispose() {
            renderCount += 1;
            article.replaceChildren();
        },
    };
}

async function loadImage(image: HTMLImageElement, context: PreviewContext): Promise<void> {
    const source = image.getAttribute(IMAGE_SOURCE_ATTRIBUTE) ?? "";
    image.removeAttribute(IMAGE_SOURCE_ATTRIBUTE);
    if (/^data:image\//i.test(source)) {
        image.src = source;
        return;
    }
    const path = resolveLocalReference(context.path(), source, context.workspaceRoot());
    const url = path === null ? null : await context.fileUrl(path);
    if (url !== null) {
        image.src = url;
        return;
    }
    const description = image.getAttribute("alt") ?? "";
    const reason = path === null ? "Pictures from the web are not loaded in the preview" : "This picture could not be found";
    image.replaceWith(h("span", { className: "preview-missing-image", text: description.length > 0 ? description : "Picture", title: `${reason}: ${source}` }));
}

function scrollToAnchor(article: HTMLElement, anchor: string): void {
    let decoded = anchor;
    try {
        decoded = decodeURIComponent(anchor);
    } catch {
        // Not an escaped anchor; use it as written.
    }
    const target = article.querySelector(`[${ANCHOR_ATTRIBUTE}="${CSS.escape(decoded.toLowerCase())}"]`);
    target?.scrollIntoView({ block: "start" });
}

/*
    Puts the block that holds source line `line` at the top, part way into it when the line
    falls inside the block, so the page moves smoothly with the editor. The end of the text
    counts as one more block boundary at the bottom of the page.
*/
function scrollToSourceLine(scroller: HTMLElement, article: HTMLElement, line: number, lineCount: number): void {
    if (!Number.isFinite(line)) {
        scroller.scrollTop = scroller.scrollHeight;
        return;
    }
    const origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
    const anchors = [...article.querySelectorAll<HTMLElement>(`[${LINE_ATTRIBUTE}]`)].map((block) => ({
        line: Number(block.getAttribute(LINE_ATTRIBUTE)),
        top: block.getBoundingClientRect().top - origin,
    }));
    const first = anchors[0];
    if (first === undefined || line <= first.line) {
        scroller.scrollTop = 0;
        return;
    }
    anchors.push({ line: Math.max(lineCount, (anchors[anchors.length - 1]?.line ?? 0) + 1), top: article.getBoundingClientRect().bottom - origin });
    let index = 0;
    while (index + 2 < anchors.length && (anchors[index + 1]?.line ?? Infinity) <= line) {
        index += 1;
    }
    const current = anchors[index] ?? first;
    const next = anchors[index + 1] ?? current;
    const progress = next.line > current.line ? (line - current.line) / (next.line - current.line) : 0;
    scroller.scrollTop = current.top + (next.top - current.top) * Math.min(1, Math.max(0, progress));
}

export function countWords(text: string): number {
    const matches = text.match(/[\p{Letter}\p{Number}]+(?:['’][\p{Letter}]+)*/gu);
    return matches?.length ?? 0;
}
