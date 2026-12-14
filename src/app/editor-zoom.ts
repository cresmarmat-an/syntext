import { wheelDeltaPixels } from "../core/wheel";
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from "./settings-schema";

// Pixels of Ctrl+wheel movement per font size step: one mouse wheel notch, or a short trackpad pinch.
export const WHEEL_PIXELS_PER_STEP = 50;
// A pause this long ends one Ctrl+wheel gesture, so leftover movement does not carry into the next.
const WHEEL_GESTURE_GAP_MS = 300;

export function clampFontSize(size: number): number {
    return Math.min(Math.max(Math.round(size), MIN_FONT_SIZE), MAX_FONT_SIZE);
}

// The font size while two fingers pinch: the size at the start, scaled by how far the fingers moved apart.
export function pinchFontSize(startSize: number, startDistance: number, distance: number): number {
    if (startDistance <= 0 || distance <= 0) {
        return clampFontSize(startSize);
    }
    return clampFontSize(startSize * (distance / startDistance));
}

/*
    Turns Ctrl+wheel movement into whole font size steps. Wheel up (a negative delta) makes the
    text larger, as in browsers. Movement smaller than one step is kept until the gesture pauses.
*/
export class WheelZoomAccumulator {
    private pending = 0;
    private lastEventAt = Number.NEGATIVE_INFINITY;

    steps(deltaPixels: number, now: number): number {
        if (now - this.lastEventAt > WHEEL_GESTURE_GAP_MS) {
            this.pending = 0;
        }
        this.lastEventAt = now;
        this.pending -= deltaPixels;
        const steps = Math.trunc(this.pending / WHEEL_PIXELS_PER_STEP);
        this.pending -= steps * WHEEL_PIXELS_PER_STEP;
        return steps;
    }
}

export interface EditorZoomTarget {
    fontSize(): number;
    // Shows a size while a pinch is under way, without saving it.
    preview(size: number): void;
    // Saves the size to the font size setting.
    commit(size: number): void;
    // Ctrl on Windows and Linux, Cmd on macOS.
    isZoomModifier(event: WheelEvent): boolean;
}

const EDITOR_SELECTOR = ".cm-editor";

/*
    Ctrl+wheel (and trackpad pinch, which arrives as Ctrl+wheel) and two-finger pinch on touch
    screens change the editor font size while the pointer is over an editor. Returns a function
    that removes the listeners.
*/
export function installEditorZoom(root: HTMLElement, target: EditorZoomTarget): () => void {
    const wheel = new WheelZoomAccumulator();
    const onWheel = (event: WheelEvent): void => {
        if (!target.isZoomModifier(event) || !isInsideEditor(event.target)) {
            return;
        }
        // Without this the editor would scroll, or the webview would zoom the whole window.
        event.preventDefault();
        const steps = wheel.steps(wheelDeltaPixels(event.deltaY, event.deltaMode), event.timeStamp);
        if (steps !== 0) {
            const size = clampFontSize(target.fontSize() + steps);
            if (size !== target.fontSize()) {
                target.commit(size);
            }
        }
    };

    let pinch: { startSize: number; startDistance: number; size: number } | null = null;
    const onTouchStart = (event: TouchEvent): void => {
        if (event.touches.length !== 2 || !isInsideEditor(event.target)) {
            return;
        }
        const startSize = target.fontSize();
        pinch = { startSize, startDistance: touchDistance(event.touches), size: startSize };
    };
    const onTouchMove = (event: TouchEvent): void => {
        if (pinch === null || event.touches.length !== 2) {
            return;
        }
        // Two fingers on the editor zoom its text, not the page, and do not scroll it.
        event.preventDefault();
        const size = pinchFontSize(pinch.startSize, pinch.startDistance, touchDistance(event.touches));
        if (size !== pinch.size) {
            pinch.size = size;
            target.preview(size);
        }
    };
    const onTouchEnd = (event: TouchEvent): void => {
        if (pinch === null || event.touches.length >= 2) {
            return;
        }
        const { startSize, size } = pinch;
        pinch = null;
        if (size !== startSize) {
            target.commit(size);
        }
    };

    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("touchstart", onTouchStart, { passive: true });
    root.addEventListener("touchmove", onTouchMove, { passive: false });
    root.addEventListener("touchend", onTouchEnd, { passive: true });
    root.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
        root.removeEventListener("wheel", onWheel);
        root.removeEventListener("touchstart", onTouchStart);
        root.removeEventListener("touchmove", onTouchMove);
        root.removeEventListener("touchend", onTouchEnd);
        root.removeEventListener("touchcancel", onTouchEnd);
    };
}

function isInsideEditor(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest(EDITOR_SELECTOR) !== null;
}

function touchDistance(touches: TouchList): number {
    const first = touches[0];
    const second = touches[1];
    if (first === undefined || second === undefined) {
        return 0;
    }
    return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
}
