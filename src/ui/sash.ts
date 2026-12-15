import { h } from "./dom";

export interface SashOptions {
    // "vertical" sits between two columns and drags sideways; "horizontal" sits between rows.
    orientation: "vertical" | "horizontal";
    // The size of the part the sash resizes when the drag starts, in CSS pixels.
    currentSize(): number;
    /*
        Applies a new size while dragging. The sash passes the size the pointer asks for;
        the owner clamps it and returns the size it actually used.
    */
    resize(size: number): number;
    // +1 when moving the pointer right or down grows the part, -1 when it shrinks it.
    growDirection(): 1 | -1;
    // The drag ended; a good moment to save the size.
    onDidEnd(): void;
    // A double click puts the default size back.
    onDidReset(): void;
}

/*
    A thin drag handle between two parts of the workbench. Pointer capture keeps the drag going
    when the pointer leaves the handle, and the body cursor is set for the whole drag so text
    under the pointer does not get selected or flicker to another cursor.
*/
export function createSash(options: SashOptions): HTMLElement {
    const sash = h("div", { className: `sash ${options.orientation}`, attrs: { role: "separator", "aria-orientation": options.orientation } });
    let startPointer = 0;
    let startSize = 0;
    let pointerId: number | null = null;

    const pointerPosition = (event: PointerEvent): number => (options.orientation === "vertical" ? event.clientX : event.clientY);

    sash.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) {
            return;
        }
        event.preventDefault();
        pointerId = event.pointerId;
        sash.setPointerCapture(event.pointerId);
        startPointer = pointerPosition(event);
        startSize = options.currentSize();
        sash.classList.add("active");
        document.documentElement.classList.add(options.orientation === "vertical" ? "sash-dragging-x" : "sash-dragging-y");
    });
    sash.addEventListener("pointermove", (event) => {
        if (event.pointerId !== pointerId) {
            return;
        }
        const delta = (pointerPosition(event) - startPointer) * options.growDirection();
        options.resize(startSize + delta);
    });
    const finish = (event: PointerEvent): void => {
        if (event.pointerId !== pointerId) {
            return;
        }
        pointerId = null;
        sash.classList.remove("active");
        document.documentElement.classList.remove("sash-dragging-x", "sash-dragging-y");
        if (sash.hasPointerCapture(event.pointerId)) {
            sash.releasePointerCapture(event.pointerId);
        }
        options.onDidEnd();
    };
    sash.addEventListener("pointerup", finish);
    sash.addEventListener("pointercancel", finish);
    sash.addEventListener("dblclick", () => options.onDidReset());
    return sash;
}
