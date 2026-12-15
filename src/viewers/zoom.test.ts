import { describe, expect, it } from "vitest";
import { MAX_ZOOM, MIN_ZOOM, clampZoom, formatZoom, stepZoom } from "./zoom";

describe("stepZoom", () => {
    it("moves to the neighbouring fixed level", () => {
        expect(stepZoom(1, 1)).toBe(1.1);
        expect(stepZoom(1, -1)).toBe(0.9);
    });

    it("snaps a fitted zoom to the next level in the chosen direction", () => {
        expect(stepZoom(0.8, 1)).toBe(0.9);
        expect(stepZoom(0.8, -1)).toBe(0.75);
        expect(stepZoom(1.003, 1)).toBe(1.1);
    });

    it("stops at the ends", () => {
        expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
        expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
    });
});

describe("clampZoom and formatZoom", () => {
    it("keeps zoom in range and falls back for bad numbers", () => {
        expect(clampZoom(100)).toBe(MAX_ZOOM);
        expect(clampZoom(0)).toBe(MIN_ZOOM);
        expect(clampZoom(Number.NaN)).toBe(1);
        expect(formatZoom(1.254)).toBe("125%");
    });
});
