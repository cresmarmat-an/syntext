import { describe, expect, it } from "vitest";
import { KeyboardEstimator } from "./mobile-viewport";

describe("KeyboardEstimator", () => {
    it("sees no keyboard at the full height", () => {
        expect(new KeyboardEstimator().isOpen(412, 860)).toBe(false);
    });

    it("sees the keyboard when the visible height drops by a large share", () => {
        const estimator = new KeyboardEstimator();
        estimator.isOpen(412, 860);
        expect(estimator.isOpen(412, 520)).toBe(true);
        expect(estimator.isOpen(412, 860)).toBe(false);
    });

    it("ignores small drops", () => {
        const estimator = new KeyboardEstimator();
        estimator.isOpen(412, 860);
        expect(estimator.isOpen(412, 790)).toBe(false);
    });

    it("keeps a separate full height for each orientation", () => {
        const estimator = new KeyboardEstimator();
        estimator.isOpen(412, 860);
        // Turned sideways: a lower height at a new width is the full landscape screen.
        expect(estimator.isOpen(860, 380)).toBe(false);
        expect(estimator.isOpen(860, 200)).toBe(true);
        expect(estimator.isOpen(412, 860)).toBe(false);
    });

    it("treats zero or missing sizes as no keyboard", () => {
        const estimator = new KeyboardEstimator();
        expect(estimator.isOpen(0, 500)).toBe(false);
        expect(estimator.isOpen(412, 0)).toBe(false);
        expect(estimator.isOpen(Number.NaN, 500)).toBe(false);
    });
});
