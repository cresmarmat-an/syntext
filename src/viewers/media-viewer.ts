import { basename } from "../core/paths";
import { h } from "../ui/dom";
import { blobUrl, type FileViewer, type ViewerSource } from "./viewer";
import { mimeTypeFor } from "./viewer-kinds";

/*
    Plays an audio or video file with the webview's own controls. Which codecs work depends on
    the system (GStreamer plugins on Linux), so a file it cannot play says so instead of
    showing a dead player.
*/
export function createMediaViewer(kind: "audio" | "video", source: ViewerSource): FileViewer {
    const url = blobUrl(source.bytes, mimeTypeFor(source.path));
    const player = h(kind, { className: `viewer-media ${kind}`, attrs: { controls: "", preload: "metadata", "aria-label": basename(source.path) } });
    const stage = h("div", { className: "viewer-scroll media-stage" }, player);
    player.addEventListener("error", () => {
        stage.replaceChildren(h("div", { className: "viewer-message", text: `This ${kind} file cannot be played here. This system may lack the codec it needs.` }));
    });
    player.src = url;
    return {
        element: h("div", { className: "viewer media-viewer" }, stage),
        dispose: () => {
            player.pause();
            player.removeAttribute("src");
            player.load();
            URL.revokeObjectURL(url);
        },
    };
}
