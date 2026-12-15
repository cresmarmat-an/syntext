// How long a finger rests on an element before it counts as a long press.
const LONG_PRESS_MS = 500;
// How far the finger may wander during the press, so a scroll does not open a menu.
const LONG_PRESS_SLOP_PX = 10;
// A long press can also raise a contextmenu event; one menu per press is enough.
const MENU_DEDUPE_MS = 800;

/*
    Calls `open` with the pointer position on a right click, or on a long press with a finger.
    Returns a function that removes the listeners.
*/
export function onContextMenu(element: HTMLElement, open: (x: number, y: number) => void): () => void {
    let lastOpenedAt = 0;
    const openOnce = (x: number, y: number): void => {
        if (Date.now() - lastOpenedAt < MENU_DEDUPE_MS) {
            return;
        }
        lastOpenedAt = Date.now();
        open(x, y);
    };
    const onMenu = (event: MouseEvent): void => {
        event.preventDefault();
        openOnce(event.clientX, event.clientY);
    };
    const onPointerDown = (event: PointerEvent): void => {
        if (event.pointerType !== "touch") {
            return;
        }
        const startX = event.clientX;
        const startY = event.clientY;
        const cancel = (): void => {
            clearTimeout(timer);
            element.removeEventListener("pointermove", onMove);
            element.removeEventListener("pointerup", cancel);
            element.removeEventListener("pointercancel", cancel);
        };
        const onMove = (move: PointerEvent): void => {
            if (Math.hypot(move.clientX - startX, move.clientY - startY) > LONG_PRESS_SLOP_PX) {
                cancel();
            }
        };
        const timer = setTimeout(() => {
            cancel();
            openOnce(startX, startY);
        }, LONG_PRESS_MS);
        element.addEventListener("pointermove", onMove);
        element.addEventListener("pointerup", cancel);
        element.addEventListener("pointercancel", cancel);
    };
    element.addEventListener("contextmenu", onMenu);
    element.addEventListener("pointerdown", onPointerDown);
    return () => {
        element.removeEventListener("contextmenu", onMenu);
        element.removeEventListener("pointerdown", onPointerDown);
    };
}
