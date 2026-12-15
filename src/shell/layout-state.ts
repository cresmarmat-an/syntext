import type { PanelViewId, SideViewId } from "./shell";

// What the desktop workbench remembers between launches: which parts are open and their sizes.
export interface WorkbenchLayoutState {
    sideBarVisible: boolean;
    sideView: SideViewId;
    sideBarWidth: number;
    panelVisible: boolean;
    panelView: PanelViewId;
    panelHeight: number;
    // The panel fills the space of the editors until it is restored or closed.
    panelMaximized: boolean;
    // The Outline section under the folder tree in the Explorer.
    outlineExpanded: boolean;
}

export const SIDE_VIEWS: readonly SideViewId[] = ["explorer", "search", "outline", "extensions"];
export const PANEL_VIEWS: readonly PanelViewId[] = ["terminal", "output"];

export const SIDE_BAR_WIDTH = { min: 170, default: 260, max: 640 } as const;
export const PANEL_HEIGHT = { min: 100, default: 240, max: 1200 } as const;

export const DEFAULT_LAYOUT_STATE: Readonly<WorkbenchLayoutState> = {
    sideBarVisible: true,
    sideView: "explorer",
    sideBarWidth: SIDE_BAR_WIDTH.default,
    panelVisible: false,
    panelView: "terminal",
    panelHeight: PANEL_HEIGHT.default,
    panelMaximized: false,
    outlineExpanded: false,
};

export function clampSize(value: number, range: { min: number; max: number }): number {
    return Math.round(Math.min(range.max, Math.max(range.min, value)));
}

/*
    Reads a stored layout, keeping each valid field and using the default for the rest, so a
    hand-edited or older record never breaks startup. Views this build or platform lacks fall
    back to the first one it has.
*/
export function parseLayoutState(raw: unknown, panelViews: readonly PanelViewId[]): WorkbenchLayoutState {
    const state: WorkbenchLayoutState = { ...DEFAULT_LAYOUT_STATE, panelView: panelViews[0] ?? DEFAULT_LAYOUT_STATE.panelView };
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return state;
    }
    const stored = raw as Record<string, unknown>;
    const flag = (key: keyof WorkbenchLayoutState): boolean | undefined => (typeof stored[key] === "boolean" ? stored[key] : undefined);
    const size = (key: keyof WorkbenchLayoutState): number | undefined => {
        const value = stored[key];
        return typeof value === "number" && Number.isFinite(value) ? value : undefined;
    };

    state.sideBarVisible = flag("sideBarVisible") ?? state.sideBarVisible;
    state.panelVisible = flag("panelVisible") ?? state.panelVisible;
    state.panelMaximized = flag("panelMaximized") ?? state.panelMaximized;
    state.outlineExpanded = flag("outlineExpanded") ?? state.outlineExpanded;
    const width = size("sideBarWidth");
    if (width !== undefined) {
        state.sideBarWidth = clampSize(width, SIDE_BAR_WIDTH);
    }
    const height = size("panelHeight");
    if (height !== undefined) {
        state.panelHeight = clampSize(height, PANEL_HEIGHT);
    }
    const sideView = stored["sideView"];
    if (SIDE_VIEWS.some((view) => view === sideView)) {
        state.sideView = sideView as SideViewId;
    }
    const panelView = stored["panelView"];
    if (panelViews.some((view) => view === panelView)) {
        state.panelView = panelView as PanelViewId;
    }
    if (panelViews.length === 0) {
        state.panelVisible = false;
    }
    // A maximized panel that is closed would leave nothing to restore it from.
    state.panelMaximized = state.panelMaximized && state.panelVisible;
    return state;
}
