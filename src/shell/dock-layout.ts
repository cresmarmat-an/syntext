import type { SerializedDockview } from "dockview-core";

// The parts of a serialized dockview grid node that restoring needs.
interface SerializedGridNode {
    type: "leaf" | "branch";
    data: unknown;
    size?: number;
    visible?: boolean;
}

/*
    dockview's toJSON records each panel at its visible size, which leaves out the share of the
    gaps between panels, but fromJSON reads that number as the panel's full size including its
    share. Restoring then hands the missing gap space out in proportion, and taking the share off
    again makes the smaller panels a few pixels narrower on every launch. Adding each visible
    child's share back before restoring makes a save and restore at the same size exact.
*/
export function layoutForRestore(layout: SerializedDockview, gap: number): SerializedDockview {
    if (gap <= 0) {
        return layout;
    }
    return {
        ...layout,
        grid: { ...layout.grid, root: withGapShares(layout.grid.root, gap) },
        ...(layout.floatingGroups === undefined ? {} : { floatingGroups: layout.floatingGroups.map((floating) => withNestedGrid(floating, gap)) }),
        ...(layout.popoutGroups === undefined ? {} : { popoutGroups: layout.popoutGroups.map((popout) => withNestedGrid(popout, gap)) }),
    };
}

// Floating and popout windows hold their own grid, built with the same gap as the main one.
function withNestedGrid<T extends { grid?: { root: object } }>(group: T, gap: number): T {
    if (group.grid === undefined) {
        return group;
    }
    return { ...group, grid: { ...group.grid, root: withGapShares(group.grid.root as SerializedGridNode, gap) } };
}

/*
    A branch with n visible children has n - 1 gaps, and dockview gives each visible child an
    equal share of them. Hidden children keep the size they had when shown, so they are left as
    they are.
*/
export function withGapShares<T extends SerializedGridNode>(node: T, gap: number): T {
    if (node.type !== "branch" || !Array.isArray(node.data)) {
        return node;
    }
    const children = node.data as SerializedGridNode[];
    const visibleCount = children.filter((child) => child.visible !== false).length;
    const share = visibleCount > 1 ? (gap * (visibleCount - 1)) / visibleCount : 0;
    const data = children.map((child) => {
        const nested = withGapShares(child, gap);
        if (child.visible === false || typeof nested.size !== "number") {
            return nested;
        }
        return { ...nested, size: nested.size + share };
    });
    return { ...node, data };
}
