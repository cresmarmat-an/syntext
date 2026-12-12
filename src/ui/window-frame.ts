import type { ResizeDirection, WindowControls } from "../platform/backend";
import { h } from "./dom";

const EDGES: ReadonlyArray<{ direction: ResizeDirection; className: string }> = [
    { direction: "North", className: "n" },
    { direction: "South", className: "s" },
    { direction: "East", className: "e" },
    { direction: "West", className: "w" },
    { direction: "NorthEast", className: "ne" },
    { direction: "NorthWest", className: "nw" },
    { direction: "SouthEast", className: "se" },
    { direction: "SouthWest", className: "sw" },
];

/*
    Invisible strips along the window edges that start a native resize. Linux window managers
    give an undecorated window no resize border of its own; Windows keeps one, so this is Linux only.
*/
export function resizeHandles(window: WindowControls, reportError: (error: unknown) => void): HTMLElement {
    const frame = h("div", { className: "window-frame", attrs: { "aria-hidden": "true" } });
    for (const edge of EDGES) {
        const handle = h("div", { className: `resize-handle ${edge.className}` });
        handle.addEventListener("pointerdown", (event) => {
            if (event.button !== 0) {
                return;
            }
            event.preventDefault();
            window.startResize(edge.direction).catch(reportError);
        });
        frame.append(handle);
    }
    return frame;
}
