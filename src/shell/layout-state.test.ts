import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT_STATE, PANEL_HEIGHT, SIDE_BAR_WIDTH, clampSize, parseLayoutState } from "./layout-state";

const DESKTOP_PANELS = ["terminal", "output"] as const;

describe("clampSize", () => {
    it("keeps values inside the range and rounds them", () => {
        expect(clampSize(300.6, SIDE_BAR_WIDTH)).toBe(301);
        expect(clampSize(10, SIDE_BAR_WIDTH)).toBe(SIDE_BAR_WIDTH.min);
        expect(clampSize(99999, PANEL_HEIGHT)).toBe(PANEL_HEIGHT.max);
        expect(clampSize(-5, PANEL_HEIGHT)).toBe(PANEL_HEIGHT.min);
    });
});

describe("parseLayoutState", () => {
    it("returns the defaults for missing or malformed records", () => {
        for (const raw of [undefined, null, "layout", 42, [], {}]) {
            expect(parseLayoutState(raw, DESKTOP_PANELS)).toEqual(DEFAULT_LAYOUT_STATE);
        }
    });

    it("keeps valid fields and replaces invalid ones", () => {
        const state = parseLayoutState(
            {
                sideBarVisible: false,
                sideView: "search",
                sideBarWidth: "wide",
                panelVisible: true,
                panelView: "output",
                panelHeight: Number.NaN,
                outlineExpanded: 1,
            },
            DESKTOP_PANELS,
        );
        expect(state.sideBarVisible).toBe(false);
        expect(state.sideView).toBe("search");
        expect(state.sideBarWidth).toBe(SIDE_BAR_WIDTH.default);
        expect(state.panelVisible).toBe(true);
        expect(state.panelView).toBe("output");
        expect(state.panelHeight).toBe(PANEL_HEIGHT.default);
        expect(state.outlineExpanded).toBe(false);
    });

    it("clamps stored sizes", () => {
        const state = parseLayoutState({ sideBarWidth: 5, panelHeight: 5000 }, DESKTOP_PANELS);
        expect(state.sideBarWidth).toBe(SIDE_BAR_WIDTH.min);
        expect(state.panelHeight).toBe(PANEL_HEIGHT.max);
    });

    it("ignores views this build does not have", () => {
        const state = parseLayoutState({ sideView: "debug", panelView: "terminal" }, ["output"]);
        expect(state.sideView).toBe("explorer");
        expect(state.panelView).toBe("output");
    });

    it("keeps the panel closed when the platform has no panel views", () => {
        const state = parseLayoutState({ panelVisible: true, panelMaximized: true }, []);
        expect(state.panelVisible).toBe(false);
        expect(state.panelMaximized).toBe(false);
    });

    it("drops a maximized flag on a closed panel", () => {
        const state = parseLayoutState({ panelVisible: false, panelMaximized: true }, DESKTOP_PANELS);
        expect(state.panelMaximized).toBe(false);
        expect(parseLayoutState({ panelVisible: true, panelMaximized: true }, DESKTOP_PANELS).panelMaximized).toBe(true);
    });
});
