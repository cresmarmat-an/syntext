import { describe, expect, it } from "vitest";
import { clampFontSize, pinchFontSize, WHEEL_PIXELS_PER_STEP, WheelZoomAccumulator } from "./editor-zoom";
import { wheelDeltaPixels } from "../core/wheel";
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from "./settings-schema";

describe("clampFontSize", () => {
    it("rounds and keeps sizes inside the allowed range", () => {
        expect(clampFontSize(14.4)).toBe(14);
        expect(clampFontSize(MIN_FONT_SIZE - 5)).toBe(MIN_FONT_SIZE);
        expect(clampFontSize(MAX_FONT_SIZE + 5)).toBe(MAX_FONT_SIZE);
    });
});

describe("pinchFontSize", () => {
    it("scales the starting size by how far the fingers moved", () => {
        expect(pinchFontSize(14, 100, 200)).toBe(MAX_FONT_SIZE);
        expect(pinchFontSize(14, 100, 150)).toBe(21);
        expect(pinchFontSize(14, 100, 50)).toBe(MIN_FONT_SIZE);
    });

    it("keeps the size when a distance is zero", () => {
        expect(pinchFontSize(14, 0, 120)).toBe(14);
        expect(pinchFontSize(14, 120, 0)).toBe(14);
    });
});

describe("wheelDeltaPixels", () => {
    it("converts line and page deltas to pixels", () => {
        expect(wheelDeltaPixels(10, 0)).toBe(10);
        expect(wheelDeltaPixels(3, 1)).toBe(48);
        expect(wheelDeltaPixels(-1, 2)).toBe(-400);
    });
});

describe("WheelZoomAccumulator", () => {
    it("makes the text larger on wheel up and smaller on wheel down", () => {
        const wheel = new WheelZoomAccumulator();
        expect(wheel.steps(-WHEEL_PIXELS_PER_STEP * 2, 0)).toBe(2);
        expect(wheel.steps(WHEEL_PIXELS_PER_STEP, 10)).toBe(-1);
    });

    it("adds up small trackpad movements into one step", () => {
        const wheel = new WheelZoomAccumulator();
        expect(wheel.steps(-20, 0)).toBe(0);
        expect(wheel.steps(-20, 10)).toBe(0);
        expect(wheel.steps(-20, 20)).toBe(1);
    });

    it("drops leftover movement after a pause", () => {
        const wheel = new WheelZoomAccumulator();
        expect(wheel.steps(-40, 0)).toBe(0);
        expect(wheel.steps(-40, 1_000)).toBe(0);
    });
});
