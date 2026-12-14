// Pixel sizes for wheel events that report lines or pages instead of pixels.
const PIXELS_PER_LINE = 16;
const PIXELS_PER_PAGE = 400;
// WheelEvent.deltaMode values, named here so this file also runs outside a browser.
const DELTA_IN_LINES = 1;
const DELTA_IN_PAGES = 2;

// A wheel event's vertical movement in pixels, whatever unit the device reported it in.
export function wheelDeltaPixels(deltaY: number, deltaMode: number): number {
    if (deltaMode === DELTA_IN_LINES) {
        return deltaY * PIXELS_PER_LINE;
    }
    if (deltaMode === DELTA_IN_PAGES) {
        return deltaY * PIXELS_PER_PAGE;
    }
    return deltaY;
}
