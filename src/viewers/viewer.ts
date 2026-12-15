import { h, iconButton } from "../ui/dom";
import { icon, type IconName } from "../ui/icons";
import { createImageViewer } from "./image-viewer";
import { createMediaViewer } from "./media-viewer";
import type { ViewerKind } from "./viewer-kinds";

// A read-only view of one file, shown in an editor tab in place of the text editor.
export interface FileViewer {
    readonly element: HTMLElement;
    // Zooms one step in (1) or out (-1), or back to actual size (0). Absent where zoom means nothing.
    zoom?(step: ZoomStep): void;
    // Frees what the viewer holds: blob URLs, rendered pages, a PDF worker.
    dispose(): void;
}

export type ZoomStep = 1 | -1 | 0;

export interface ViewerSource {
    path: string;
    bytes: Uint8Array;
}

/*
    Builds the viewer for a file kind. The PDF and Word viewers carry large libraries, so they
    load the first time such a file is opened, not at startup.
*/
export async function createViewer(kind: ViewerKind, source: ViewerSource): Promise<FileViewer> {
    switch (kind) {
        case "image":
            return createImageViewer(source);
        case "audio":
        case "video":
            return createMediaViewer(kind, source);
        case "pdf": {
            const { createPdfViewer } = await import("./pdf-viewer");
            return createPdfViewer(source);
        }
        case "docx": {
            const { createDocxViewer } = await import("./docx-viewer");
            return createDocxViewer(source);
        }
    }
}

export interface ToolbarButton {
    icon: IconName;
    label: string;
    run(): void;
}

// The strip above a viewer: a status text on the left and icon buttons on the right.
export function viewerToolbar(status: HTMLElement, buttons: readonly ToolbarButton[]): HTMLElement {
    const actions = buttons.map((button) => iconButton({ icon: icon(button.icon), label: button.label, onClick: () => button.run() }));
    return h("div", { className: "viewer-toolbar" }, status, h("div", { className: "viewer-toolbar-actions" }, ...actions));
}

// A blob: URL for file bytes, so the webview can show them without a data: copy of the file.
export function blobUrl(bytes: Uint8Array, mimeType: string): string {
    return URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeType }));
}
