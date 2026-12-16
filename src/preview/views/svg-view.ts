import { h } from "../../ui/dom";
import type { PreviewContext, PreviewView } from "./preview-view";

/*
    An SVG picture drawn as an image, so scripts and links inside it never run and nothing is
    fetched. A mistake in the markup shows the parser's message instead of a blank pane.
*/
export function createSvgView(context: PreviewContext): PreviewView {
    const image = h("img", { className: "preview-svg-image", attrs: { alt: "", draggable: "false" } });
    const message = h("div", { className: "preview-error", attrs: { hidden: "" } });
    const stage = h("div", { className: "preview-svg-stage" }, image);
    const element = h("div", { className: "preview-scroll preview-svg" }, message, stage);
    let url: string | null = null;
    let renderCount = 0;

    const release = (): void => {
        if (url !== null) {
            URL.revokeObjectURL(url);
            url = null;
        }
    };

    return {
        element,
        async render(text) {
            const render = ++renderCount;
            const problem = svgProblem(text);
            message.hidden = problem === null;
            message.textContent = problem ?? "";
            if (problem !== null) {
                return "The picture has a mistake";
            }
            const next = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
            // A separate image is decoded first, so the shown picture never flashes empty.
            const probe = new Image();
            probe.src = next;
            const drawn = await probe.decode().then(
                () => true,
                () => false,
            );
            const size = drawn ? `${probe.naturalWidth} × ${probe.naturalHeight}` : "The picture could not be drawn";
            if (render !== renderCount) {
                URL.revokeObjectURL(next);
                return size;
            }
            release();
            url = next;
            image.src = next;
            image.alt = context.path();
            return size;
        },
        dispose() {
            renderCount += 1;
            image.removeAttribute("src");
            release();
        },
    };
}

// The XML parser's complaint about `text`, or null when it is a well-formed SVG document.
function svgProblem(text: string): string | null {
    const parsed = new DOMParser().parseFromString(text, "image/svg+xml");
    const error = parsed.querySelector("parsererror");
    if (error !== null) {
        const detail = (error.textContent ?? "").replace(/\s+/g, " ").trim();
        return detail.length > 0 ? detail : "The SVG markup has a mistake.";
    }
    if (parsed.documentElement.localName !== "svg") {
        return "The file does not start with an <svg> element.";
    }
    return null;
}
