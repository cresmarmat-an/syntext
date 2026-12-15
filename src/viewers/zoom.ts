/*
    Zoom levels shared by the picture and PDF viewers. The buttons step through fixed levels,
    so zooming in and back out returns to exactly the level you started from.
*/
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
const ZOOM_LEVELS: readonly number[] = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8];

export function clampZoom(zoom: number): number {
    return Number.isFinite(zoom) ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)) : 1;
}

// The next fixed level above (direction 1) or below (direction -1) the current zoom.
export function stepZoom(current: number, direction: 1 | -1): number {
    // A level within half a percent counts as the current one, so fitted zooms step cleanly.
    const tolerance = 0.005;
    if (direction > 0) {
        return ZOOM_LEVELS.find((level) => level > current + tolerance) ?? MAX_ZOOM;
    }
    return [...ZOOM_LEVELS].reverse().find((level) => level < current - tolerance) ?? MIN_ZOOM;
}

export function formatZoom(zoom: number): string {
    return `${Math.round(zoom * 100)}%`;
}
