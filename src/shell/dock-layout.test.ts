// @vitest-environment jsdom
import type { DockviewApi, SerializedDockview } from "dockview-core";
import { createDockview, themeAbyssSpaced } from "dockview-core/dist/dockview-core.js";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { layoutForRestore, withGapShares } from "./dock-layout";

const GAP_PX = 8;
const DOCK_WIDTH = 1264;
const DOCK_HEIGHT = 718;

const docks: DockviewApi[] = [];

beforeAll(() => {
    // jsdom has neither; dockview only needs them to exist for these explicit layouts.
    globalThis.ResizeObserver ??= class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
    };
    globalThis.requestAnimationFrame ??= (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0) as unknown as number;
    globalThis.cancelAnimationFrame ??= (handle: number) => clearTimeout(handle);
});

afterEach(() => {
    for (const dock of docks.splice(0)) {
        dock.dispose();
    }
});

function createDock(): DockviewApi {
    const element = document.createElement("div");
    document.body.append(element);
    const dock = createDockview(element, {
        theme: { ...themeAbyssSpaced, gap: GAP_PX },
        createComponent: () => ({ element: document.createElement("div"), init: () => undefined }),
    });
    dock.layout(DOCK_WIDTH, DOCK_HEIGHT, true);
    docks.push(dock);
    return dock;
}

// The default Syntext layout: files above the terminal on the left, the editor on the right.
function defaultLayout(): SerializedDockview {
    const dock = createDock();
    dock.addPanel({ id: "editor", component: "content" });
    dock.addPanel({ id: "files", component: "content", position: { referencePanel: "editor", direction: "left" } });
    dock.addPanel({ id: "terminal", component: "content", position: { referencePanel: "files", direction: "below" } });
    dock.getPanel("files")?.group.api.setSize({ width: 282 });
    dock.getPanel("terminal")?.group.api.setSize({ height: 235 });
    return dock.toJSON();
}

function restore(layout: SerializedDockview, prepare: (layout: SerializedDockview) => SerializedDockview): SerializedDockview {
    const dock = createDock();
    dock.fromJSON(prepare(layout));
    dock.layout(DOCK_WIDTH, DOCK_HEIGHT);
    return dock.toJSON();
}

function panelSizes(layout: SerializedDockview): number[] {
    const sizes: number[] = [];
    const walk = (node: { type: string; data: unknown; size?: number }): void => {
        sizes.push(node.size ?? -1);
        if (node.type === "branch") {
            for (const child of node.data as Array<{ type: string; data: unknown; size?: number }>) {
                walk(child);
            }
        }
    };
    walk(layout.grid.root);
    return sizes;
}

describe("restoring the dock layout", () => {
    it("keeps every panel's size across repeated launches", () => {
        const saved = defaultLayout();
        let layout = saved;
        for (let launch = 0; launch < 5; launch++) {
            layout = restore(layout, (current) => layoutForRestore(current, GAP_PX));
        }
        expect(panelSizes(layout)).toEqual(panelSizes(saved));
    });

    it("keeps three panels in a row stable, where the gap share is fractional", () => {
        const dock = createDock();
        dock.addPanel({ id: "editor", component: "content" });
        dock.addPanel({ id: "editor-2", component: "content", position: { referencePanel: "editor", direction: "right" } });
        dock.addPanel({ id: "files", component: "content", position: { referencePanel: "editor", direction: "left" } });
        dock.getPanel("files")?.group.api.setSize({ width: 282 });
        const saved = dock.toJSON();
        // dockview rounds whole-pixel sizes on the first restore, which moves a third of a pixel once.
        const first = restore(saved, (current) => layoutForRestore(current, GAP_PX));
        let layout = first;
        for (let launch = 0; launch < 5; launch++) {
            layout = restore(layout, (current) => layoutForRestore(current, GAP_PX));
        }
        expect(panelSizes(layout)).toEqual(panelSizes(first));
        panelSizes(first).forEach((size, index) => expect(Math.abs(size - (panelSizes(saved)[index] ?? 0))).toBeLessThan(1));
    });

    it("drifts without the gap shares, which is the dockview behaviour being corrected", () => {
        const saved = defaultLayout();
        const restored = restore(saved, (current) => current);
        expect(panelSizes(restored)).not.toEqual(panelSizes(saved));
    });
});

describe("withGapShares", () => {
    it("adds each visible child's share of the gaps between them", () => {
        const node = {
            type: "branch" as const,
            size: 100,
            data: [
                { type: "leaf" as const, data: {}, size: 10 },
                { type: "leaf" as const, data: {}, size: 20 },
                { type: "leaf" as const, data: {}, size: 30 },
            ],
        };
        const sizes = (withGapShares(node, 9).data as Array<{ size: number }>).map((child) => child.size);
        expect(sizes).toEqual([16, 26, 36]);
    });

    it("leaves hidden children and the branch's own size alone", () => {
        const node = {
            type: "branch" as const,
            size: 100,
            data: [
                { type: "leaf" as const, data: {}, size: 10 },
                { type: "leaf" as const, data: {}, size: 20, visible: false },
                { type: "leaf" as const, data: {}, size: 30 },
            ],
        };
        const result = withGapShares(node, 8);
        expect(result.size).toBe(100);
        expect((result.data as Array<{ size: number }>).map((child) => child.size)).toEqual([14, 20, 34]);
    });

    it("gives a single visible child no share", () => {
        const node = { type: "branch" as const, data: [{ type: "leaf" as const, data: {}, size: 40 }] };
        expect((withGapShares(node, 8).data as Array<{ size: number }>)[0]?.size).toBe(40);
    });

    it("returns the layout unchanged when there is no gap", () => {
        const layout = { grid: { root: { type: "branch", data: [] }, width: 1, height: 1, orientation: "HORIZONTAL" }, panels: {} } as unknown as SerializedDockview;
        expect(layoutForRestore(layout, 0)).toBe(layout);
    });
});
