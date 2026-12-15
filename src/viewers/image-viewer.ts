import { basename } from "../core/paths";
import { h } from "../ui/dom";
import { blobUrl, viewerToolbar, type FileViewer, type ViewerSource } from "./viewer";
import { mimeTypeFor } from "./viewer-kinds";
import { clampZoom, formatZoom, stepZoom } from "./zoom";

// From this zoom up, pixels are drawn as squares so small icons stay sharp instead of blurred.
const PIXELATED_FROM_ZOOM = 2;

/*
    Shows a picture fitted to the tab. Zoom with the buttons or Ctrl+wheel; a double click or
    double tap switches between fitted and actual size. Large pictures scroll both ways.
*/
export function createImageViewer(source: ViewerSource): FileViewer {
    const url = blobUrl(source.bytes, mimeTypeFor(source.path));
    const status = h("span", { className: "viewer-status", text: "Loading" });
    const image = h("img", { className: "viewer-image", attrs: { alt: basename(source.path), draggable: "false" } });
    const scroller = h("div", { className: "viewer-scroll image-scroll" }, h("div", { className: "image-stage" }, image));
    let zoom = 1;
    let fitted = true;

    const fitZoom = (): number => {
        const width = image.naturalWidth;
        const height = image.naturalHeight;
        if (width === 0 || height === 0) {
            return 1;
        }
        const available = Math.min((scroller.clientWidth - 32) / width, (scroller.clientHeight - 32) / height);
        // Fitting only shrinks: a small icon is shown at its real size, not blown up.
        return clampZoom(Math.min(1, available));
    };
    const apply = (): void => {
        if (fitted) {
            zoom = fitZoom();
        }
        image.style.width = `${Math.max(1, Math.round(image.naturalWidth * zoom))}px`;
        image.style.height = `${Math.max(1, Math.round(image.naturalHeight * zoom))}px`;
        image.classList.toggle("pixelated", zoom >= PIXELATED_FROM_ZOOM);
        status.textContent = `${image.naturalWidth} × ${image.naturalHeight} · ${formatZoom(zoom)}`;
    };
    const setZoom = (next: number): void => {
        fitted = false;
        zoom = clampZoom(next);
        apply();
    };
    const fit = (): void => {
        fitted = true;
        apply();
    };

    image.addEventListener("load", apply);
    image.addEventListener("error", () => {
        status.textContent = "";
        scroller.replaceChildren(h("div", { className: "viewer-message", text: "This picture could not be shown. The file may be damaged or in a format this system does not support." }));
    });
    image.addEventListener("dblclick", () => (fitted ? setZoom(1) : fit()));
    scroller.addEventListener(
        "wheel",
        (event) => {
            if (!(event.ctrlKey || event.metaKey)) {
                return;
            }
            event.preventDefault();
            setZoom(stepZoom(zoom, event.deltaY < 0 ? 1 : -1));
        },
        { passive: false },
    );
    // A tab in the background has no size; fitting to that would shrink the picture to nothing.
    const resize = new ResizeObserver(() => {
        if (fitted && scroller.clientWidth > 0) {
            apply();
        }
    });
    resize.observe(scroller);
    image.src = url;

    const toolbar = viewerToolbar(status, [
        { icon: "zoomOut", label: "Zoom Out", run: () => setZoom(stepZoom(zoom, -1)) },
        { icon: "zoomIn", label: "Zoom In", run: () => setZoom(stepZoom(zoom, 1)) },
        { icon: "actualSize", label: "Actual Size", run: () => setZoom(1) },
        { icon: "fitPage", label: "Fit to Window", run: fit },
    ]);
    return {
        element: h("div", { className: "viewer image-viewer" }, toolbar, scroller),
        zoom: (step) => setZoom(step === 0 ? 1 : stepZoom(zoom, step)),
        dispose: () => {
            resize.disconnect();
            URL.revokeObjectURL(url);
        },
    };
}
