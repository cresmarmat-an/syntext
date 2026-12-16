import { DisposableStore } from "../core/emitter";
import type { EditorArea } from "../editor/editor-area";
import type { DocumentManager } from "../workspace/document-manager";
import { openFilesRecord } from "../workspace/open-files";
import type { WorkspaceService } from "../workspace/workspace-service";
import type { Settings } from "./settings";

export interface OpenFilesTrackerDependencies {
    settings: Settings;
    workspace: WorkspaceService;
    documents: DocumentManager;
    editors: EditorArea;
    // Phones leave the reopened file unfocused, so the keyboard does not cover it at launch.
    focusRestoredFile: boolean;
}

// Opening or closing several tabs in a row writes the setting once.
const SAVE_DELAY_MS = 400;

/*
    Remembers which files are open in the current folder and reopens them when the folder is
    opened again. Saving pauses while a folder switch closes and reopens tabs, so the closing
    tabs do not overwrite the record that is about to be read.
*/
export class OpenFilesTracker {
    private readonly disposables = new DisposableStore();
    private saveTimer: ReturnType<typeof setTimeout> | null = null;
    private paused = false;

    constructor(private readonly deps: OpenFilesTrackerDependencies) {
        const schedule = (): void => this.scheduleSave();
        this.disposables.add(deps.documents.onDidOpen.on(schedule));
        this.disposables.add(deps.documents.onDidClose.on(schedule));
        this.disposables.add(deps.documents.onDidChangePath.on(schedule));
        this.disposables.add(deps.editors.onDidChangeActiveEditor.on(schedule));
        this.disposables.add(deps.editors.onDidChangeTabs.on(schedule));
    }

    dispose(): void {
        this.cancelSave();
        this.disposables.dispose();
    }

    // Writes the current folder's record now, for example before the window closes.
    flush(): void {
        this.cancelSave();
        const root = this.deps.workspace.root;
        if (root === null || this.paused) {
            return;
        }
        const paths = this.deps.editors.allGroups.flatMap((group) => group.paths);
        this.deps.settings.rememberOpenFiles(root, openFilesRecord(paths, this.deps.editors.activePath));
    }

    // Runs a folder switch with saving paused; the record of the folder being left is saved first.
    async whilePaused(work: () => Promise<void>): Promise<void> {
        this.flush();
        this.paused = true;
        try {
            await work();
        } finally {
            this.paused = false;
        }
    }

    // Reopens the files remembered for the open folder. Files that are gone are skipped.
    async restore(): Promise<void> {
        const root = this.deps.workspace.root;
        const record = root === null ? undefined : this.deps.settings.get("openFiles")[root];
        if (record === undefined) {
            return;
        }
        for (const path of record.paths) {
            await this.openQuietly(path, false);
        }
        if (record.active !== null) {
            await this.openQuietly(record.active, this.deps.focusRestoredFile);
        }
    }

    private async openQuietly(path: string, focus: boolean): Promise<void> {
        try {
            await this.deps.editors.openFile(path, { focus, recordHistory: false });
        } catch (error: unknown) {
            // A file deleted or moved since the last session is simply not reopened.
            console.warn(`Could not reopen ${path}:`, error);
        }
    }

    private scheduleSave(): void {
        if (this.paused) {
            return;
        }
        this.cancelSave();
        this.saveTimer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
    }

    private cancelSave(): void {
        if (this.saveTimer !== null) {
            clearTimeout(this.saveTimer);
            this.saveTimer = null;
        }
    }
}
