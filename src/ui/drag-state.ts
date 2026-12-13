/*
    What is being dragged inside the window. HTML drag events only expose their data on drop,
    so drop targets that must decide during dragover (the dock, the file tree) read it here.
*/
export type AppDrag =
    // `files` is the subset of `paths` that can open in an editor, which leaves out folders.
    | { kind: "files"; paths: readonly string[]; files: readonly string[] }
    | { kind: "editor"; path: string; sourceGroupId: string };

/*
    Drags carry this private type instead of plain text, so the editor's own text drop does
    not paste a path into the file when something is dropped on it.
*/
const DRAG_MIME = "application/x-syntext-drag";

let current: AppDrag | null = null;

export function startAppDrag(drag: AppDrag, transfer: DataTransfer | null): void {
    current = drag;
    if (transfer !== null) {
        transfer.effectAllowed = drag.kind === "files" ? "copyMove" : "move";
        transfer.setData(DRAG_MIME, drag.kind);
    }
}

/*
    The app drag that this drag event belongs to. The private type check keeps a stale record
    (a source row that a re-render removed never gets its dragend) from claiming a drag of
    files from another app or a dockview panel drag.
*/
export function currentAppDrag(event: Event): AppDrag | null {
    if (!(event instanceof DragEvent) || event.dataTransfer === null || !event.dataTransfer.types.includes(DRAG_MIME)) {
        return null;
    }
    return current;
}

export function endAppDrag(): void {
    current = null;
}

// A drag ended by drop, Escape or leaving the window, wherever the source element went.
window.addEventListener("dragend", endAppDrag, true);
