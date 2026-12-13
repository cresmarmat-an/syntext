/*
    Multi-selection for a tree, keyed by path. Plain clicks select one row, Ctrl or Cmd
    clicks toggle a row, and Shift clicks select the visible range from the anchor, the
    way file managers behave.
*/
export class TreeSelection {
    private readonly selected = new Set<string>();
    private anchorPath: string | null = null;

    get paths(): string[] {
        return [...this.selected];
    }

    get size(): number {
        return this.selected.size;
    }

    get anchor(): string | null {
        return this.anchorPath;
    }

    has(path: string): boolean {
        return this.selected.has(path);
    }

    selectOnly(path: string): void {
        this.selected.clear();
        this.selected.add(path);
        this.anchorPath = path;
    }

    toggle(path: string): void {
        if (this.selected.has(path)) {
            this.selected.delete(path);
        } else {
            this.selected.add(path);
        }
        this.anchorPath = path;
    }

    // Selects the rows between the anchor and `path` in display order, replacing the rest.
    extendTo(path: string, visible: readonly string[]): void {
        const anchorIndex = this.anchorPath === null ? -1 : visible.indexOf(this.anchorPath);
        const targetIndex = visible.indexOf(path);
        if (anchorIndex < 0 || targetIndex < 0) {
            this.selectOnly(path);
            return;
        }
        const [start, end] = anchorIndex <= targetIndex ? [anchorIndex, targetIndex] : [targetIndex, anchorIndex];
        this.selected.clear();
        for (const candidate of visible.slice(start, end + 1)) {
            this.selected.add(candidate);
        }
    }

    selectAll(visible: readonly string[]): void {
        this.selected.clear();
        for (const path of visible) {
            this.selected.add(path);
        }
    }

    clear(): void {
        this.selected.clear();
        this.anchorPath = null;
    }

    // Keeps only paths that still exist, after a reload or a delete.
    retain(keep: (path: string) => boolean): void {
        for (const path of [...this.selected]) {
            if (!keep(path)) {
                this.selected.delete(path);
            }
        }
        if (this.anchorPath !== null && !keep(this.anchorPath)) {
            this.anchorPath = null;
        }
    }

    // Swaps paths after a move or rename, so the moved entries stay selected.
    remap(rename: (path: string) => string): void {
        const moved = [...this.selected].map(rename);
        this.selected.clear();
        for (const path of moved) {
            this.selected.add(path);
        }
        if (this.anchorPath !== null) {
            this.anchorPath = rename(this.anchorPath);
        }
    }
}
