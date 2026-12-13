import { basename, copyName, dirname, isSameOrInside, joinPath, outermostPaths, relativePath } from "../../core/paths";
import type { WorkspaceService } from "../../workspace/workspace-service";
import { copyText } from "../clipboard";
import { showChoice } from "../modal";

export type TransferMode = "move" | "copy";

export interface ExplorerActionDependencies {
    workspace: WorkspaceService;
    reportError(message: string, error: unknown): void;
    notify(message: string): void;
}

interface ExplorerClipboard {
    mode: TransferMode;
    paths: string[];
}

/*
    The file operations behind the explorer's menus, keys and drag and drop. Each one works on
    a list of paths, reports failures per entry and carries on with the rest, so one locked
    file does not stop a ten-file move halfway without saying which one failed.
*/
export class ExplorerActions {
    private clipboard: ExplorerClipboard | null = null;

    constructor(private readonly deps: ExplorerActionDependencies) {}

    get hasClipboard(): boolean {
        return this.clipboard !== null;
    }

    // Entries marked for a move by Cut, which the tree shows dimmed until they are pasted.
    isCut(path: string): boolean {
        return this.clipboard?.mode === "move" && this.clipboard.paths.includes(path);
    }

    setClipboard(mode: TransferMode, paths: readonly string[]): void {
        this.clipboard = paths.length === 0 ? null : { mode, paths: outermostPaths(paths) };
    }

    clearClipboard(): void {
        this.clipboard = null;
    }

    // Pastes into `folder`. A cut is used up by the paste; a copy can be pasted again.
    async paste(folder: string): Promise<string[]> {
        const clipboard = this.clipboard;
        if (clipboard === null) {
            return [];
        }
        if (clipboard.mode === "move") {
            this.clipboard = null;
        }
        return this.transfer(clipboard.paths, folder, clipboard.mode);
    }

    // Moves or copies entries into `folder` and returns the paths they now have.
    async transfer(paths: readonly string[], folder: string, mode: TransferMode): Promise<string[]> {
        const results: string[] = [];
        let taken: Set<string> | null = null;
        for (const path of outermostPaths(paths)) {
            if (isSameOrInside(path, folder)) {
                this.deps.notify(`${basename(path)} cannot go inside itself.`);
                continue;
            }
            try {
                if (mode === "move") {
                    if (dirname(path) !== folder) {
                        results.push(await this.deps.workspace.moveInto(path, folder));
                    }
                    continue;
                }
                taken ??= new Set((await this.deps.workspace.readDir(folder)).map((entry) => entry.name));
                const target = joinPath(folder, copyName(basename(path), taken));
                taken.add(basename(target));
                const report = await this.deps.workspace.copy(path, target);
                if (report.skippedLinks > 0) {
                    this.deps.notify(`${report.skippedLinks} link${report.skippedLinks === 1 ? " was" : "s were"} left out of the copy of ${basename(path)}.`);
                }
                results.push(target);
            } catch (error: unknown) {
                this.deps.reportError(`Could not ${mode} ${basename(path)}.`, error);
            }
        }
        return results;
    }

    /*
        Asks first, naming what goes. On desktop entries go to the system trash; phones have no
        trash, so the question says the delete is permanent. Returns the paths deleted.
    */
    async delete(paths: readonly string[], permanent: boolean): Promise<string[]> {
        const targets = outermostPaths(paths);
        if (targets.length === 0) {
            return [];
        }
        const toTrash = this.deps.workspace.usesTrash && !permanent;
        const what = targets.length === 1 ? basename(targets[0] ?? "") : `${targets.length} items`;
        const confirmed = await showChoice(
            toTrash ? `Move ${what} to the trash?` : `Delete ${what} permanently?`,
            toTrash ? "You can restore it from the system trash." : "This cannot be undone.",
            [
                { label: "Cancel", value: false },
                { label: toTrash ? "Move to Trash" : "Delete", value: true, kind: "danger" },
            ],
            false,
        );
        if (!confirmed) {
            return [];
        }
        const deleted: string[] = [];
        for (const path of targets) {
            try {
                await this.deps.workspace.delete(path, !toTrash);
                deleted.push(path);
            } catch (error: unknown) {
                this.deps.reportError(`Could not delete ${basename(path)}.`, error);
            }
        }
        return deleted;
    }

    // Returns the new path, or null when the rename failed or changed nothing.
    async rename(path: string, name: string): Promise<string | null> {
        if (name === basename(path)) {
            return null;
        }
        try {
            return await this.deps.workspace.rename(path, name);
        } catch (error: unknown) {
            this.deps.reportError(`Could not rename ${basename(path)}.`, error);
            return null;
        }
    }

    async copyPaths(paths: readonly string[], relative: boolean): Promise<void> {
        const root = this.deps.workspace.root ?? "";
        const text = paths.map((path) => (relative ? relativePath(root, path) : path)).join("\n");
        try {
            await copyText(text);
        } catch (error: unknown) {
            this.deps.reportError("Could not copy the path.", error);
        }
    }

    async reveal(path: string): Promise<void> {
        try {
            await this.deps.workspace.reveal(path);
        } catch (error: unknown) {
            this.deps.reportError(`Could not show ${basename(path)} in the file manager.`, error);
        }
    }
}
