import type { AutoSaveMode } from "../app/settings-schema";
import type { Disposable } from "../core/emitter";
import type { SaveReason } from "./document-manager";

// The parts of an open file auto save needs.
export interface AutoSaveDocument {
    readonly path: string;
    readonly isDirty: boolean;
    readonly onDidChangeContent: { on(listener: () => void): Disposable };
}

export interface AutoSaveDeps<D extends AutoSaveDocument> {
    onDidOpen: { on(listener: (document: D) => void): Disposable };
    onDidClose: { on(listener: (document: D) => void): Disposable };
    openDocuments(): D[];
    save(document: D, reason: SaveReason): Promise<void>;
    mode(): AutoSaveMode;
    delayMs(): number;
    // Called once per file when saving fails, and again only after a save of it succeeds.
    reportError(document: D, error: unknown): void;
}

interface TrackedDocument {
    contentListener: Disposable;
    timer: ReturnType<typeof setTimeout> | null;
    saving: boolean;
    // Another save was asked for while one was running; it runs when that one ends.
    saveAgain: SaveReason | null;
    errorReported: boolean;
}

/*
    Saves changed files on its own, either after a pause in typing or when the window loses
    focus, depending on the auto save setting. Saves of one file never overlap, so an older
    write cannot land after a newer one.
*/
export class AutoSaver<D extends AutoSaveDocument> implements Disposable {
    private readonly tracked = new Map<D, TrackedDocument>();
    private readonly subscriptions: Disposable[];

    constructor(private readonly deps: AutoSaveDeps<D>) {
        this.subscriptions = [deps.onDidOpen.on((document) => this.track(document)), deps.onDidClose.on((document) => this.untrack(document))];
        for (const document of deps.openDocuments()) {
            this.track(document);
        }
    }

    // Call when the window loses focus.
    handleFocusLost(): void {
        if (this.deps.mode() !== "onFocusChange") {
            return;
        }
        for (const document of this.tracked.keys()) {
            if (document.isDirty) {
                void this.save(document, "focusChange");
            }
        }
    }

    // Call when the auto save setting changes, so waiting saves follow the new mode.
    handleModeChanged(): void {
        for (const [document, state] of this.tracked) {
            this.clearTimer(state);
            if (document.isDirty) {
                this.schedule(document, state);
            }
        }
    }

    dispose(): void {
        for (const subscription of this.subscriptions) {
            subscription.dispose();
        }
        for (const document of [...this.tracked.keys()]) {
            this.untrack(document);
        }
    }

    private track(document: D): void {
        if (this.tracked.has(document)) {
            return;
        }
        const state: TrackedDocument = {
            contentListener: document.onDidChangeContent.on(() => this.schedule(document, state)),
            timer: null,
            saving: false,
            saveAgain: null,
            errorReported: false,
        };
        this.tracked.set(document, state);
    }

    private untrack(document: D): void {
        const state = this.tracked.get(document);
        if (state === undefined) {
            return;
        }
        this.clearTimer(state);
        state.contentListener.dispose();
        this.tracked.delete(document);
    }

    private schedule(document: D, state: TrackedDocument): void {
        this.clearTimer(state);
        if (this.deps.mode() !== "afterDelay") {
            return;
        }
        state.timer = setTimeout(() => {
            state.timer = null;
            if (document.isDirty) {
                void this.save(document, "afterDelay");
            }
        }, this.deps.delayMs());
    }

    private clearTimer(state: TrackedDocument): void {
        if (state.timer !== null) {
            clearTimeout(state.timer);
            state.timer = null;
        }
    }

    private async save(document: D, reason: SaveReason): Promise<void> {
        const state = this.tracked.get(document);
        if (state === undefined) {
            return;
        }
        if (state.saving) {
            state.saveAgain = reason;
            return;
        }
        state.saving = true;
        try {
            await this.deps.save(document, reason);
            state.errorReported = false;
        } catch (error: unknown) {
            if (!state.errorReported) {
                state.errorReported = true;
                this.deps.reportError(document, error);
            }
        } finally {
            state.saving = false;
        }
        const again = state.saveAgain;
        state.saveAgain = null;
        if (again !== null && this.tracked.get(document) === state && document.isDirty) {
            await this.save(document, again);
        }
    }
}
