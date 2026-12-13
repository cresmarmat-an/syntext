import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AutoSaveMode } from "../app/settings-schema";
import { Emitter } from "../core/emitter";
import type { SaveReason } from "./document-manager";
import { AutoSaver } from "./auto-saver";

class FakeDocument {
    isDirty = false;
    version = 0;
    readonly onDidChangeContent = new Emitter<void>();

    constructor(readonly path: string) {}

    type(): void {
        this.isDirty = true;
        this.version++;
        this.onDidChangeContent.emit();
    }
}

interface Harness {
    saver: AutoSaver<FakeDocument>;
    opened: Emitter<FakeDocument>;
    closed: Emitter<FakeDocument>;
    saves: Array<{ path: string; reason: SaveReason }>;
    errors: string[];
    setMode(mode: AutoSaveMode): void;
    failSaves(error: Error | null): void;
    holdSaves(): () => void;
}

function createHarness(initialMode: AutoSaveMode, documents: FakeDocument[] = []): Harness {
    let mode = initialMode;
    let failure: Error | null = null;
    let gate: Promise<void> | null = null;
    const opened = new Emitter<FakeDocument>();
    const closed = new Emitter<FakeDocument>();
    const saves: Array<{ path: string; reason: SaveReason }> = [];
    const errors: string[] = [];
    const saver = new AutoSaver<FakeDocument>({
        onDidOpen: opened,
        onDidClose: closed,
        openDocuments: () => documents,
        save: async (document, reason) => {
            saves.push({ path: document.path, reason });
            // Like a real save, only the text present when the save started counts as saved.
            const savedVersion = document.version;
            if (gate !== null) {
                await gate;
            }
            if (failure !== null) {
                throw failure;
            }
            if (document.version === savedVersion) {
                document.isDirty = false;
            }
        },
        mode: () => mode,
        delayMs: () => 1000,
        reportError: (document, error) => errors.push(`${document.path}: ${(error as Error).message}`),
    });
    return {
        saver,
        opened,
        closed,
        saves,
        errors,
        setMode: (next) => {
            mode = next;
        },
        failSaves: (error) => {
            failure = error;
        },
        holdSaves: () => {
            let release = (): void => undefined;
            gate = new Promise((resolve) => {
                release = () => {
                    gate = null;
                    resolve();
                };
            });
            return release;
        },
    };
}

describe("auto save", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("saves after a pause in typing, once", async () => {
        const harness = createHarness("afterDelay");
        const file = new FakeDocument("a.ts");
        harness.opened.emit(file);
        file.type();
        await vi.advanceTimersByTimeAsync(600);
        file.type();
        await vi.advanceTimersByTimeAsync(600);
        expect(harness.saves).toEqual([]);
        await vi.advanceTimersByTimeAsync(400);
        expect(harness.saves).toEqual([{ path: "a.ts", reason: "afterDelay" }]);
    });

    it("does nothing when off", async () => {
        const harness = createHarness("off");
        const file = new FakeDocument("a.ts");
        harness.opened.emit(file);
        file.type();
        harness.saver.handleFocusLost();
        await vi.advanceTimersByTimeAsync(5000);
        expect(harness.saves).toEqual([]);
    });

    it("saves changed files when focus is lost", async () => {
        const clean = new FakeDocument("clean.ts");
        const changed = new FakeDocument("changed.ts");
        const harness = createHarness("onFocusChange", [clean, changed]);
        changed.type();
        await vi.advanceTimersByTimeAsync(5000);
        expect(harness.saves).toEqual([]);
        harness.saver.handleFocusLost();
        await vi.advanceTimersByTimeAsync(0);
        expect(harness.saves).toEqual([{ path: "changed.ts", reason: "focusChange" }]);
    });

    it("stops waiting saves of a closed file", async () => {
        const harness = createHarness("afterDelay");
        const file = new FakeDocument("a.ts");
        harness.opened.emit(file);
        file.type();
        harness.closed.emit(file);
        await vi.advanceTimersByTimeAsync(5000);
        expect(harness.saves).toEqual([]);
    });

    it("follows a change of mode", async () => {
        const harness = createHarness("off");
        const file = new FakeDocument("a.ts");
        harness.opened.emit(file);
        file.type();
        harness.setMode("afterDelay");
        harness.saver.handleModeChanged();
        await vi.advanceTimersByTimeAsync(1000);
        expect(harness.saves).toHaveLength(1);
    });

    it("reports a failing file once until a save succeeds", async () => {
        const harness = createHarness("afterDelay");
        const file = new FakeDocument("a.ts");
        harness.opened.emit(file);
        harness.failSaves(new Error("disk full"));
        file.type();
        await vi.advanceTimersByTimeAsync(1000);
        file.type();
        await vi.advanceTimersByTimeAsync(1000);
        expect(harness.saves).toHaveLength(2);
        expect(harness.errors).toEqual(["a.ts: disk full"]);
        harness.failSaves(null);
        file.type();
        await vi.advanceTimersByTimeAsync(1000);
        harness.failSaves(new Error("gone"));
        file.type();
        await vi.advanceTimersByTimeAsync(1000);
        expect(harness.errors).toEqual(["a.ts: disk full", "a.ts: gone"]);
    });

    it("never runs two saves of one file at once", async () => {
        const harness = createHarness("onFocusChange");
        const file = new FakeDocument("a.ts");
        harness.opened.emit(file);
        file.type();
        const release = harness.holdSaves();
        harness.saver.handleFocusLost();
        await vi.advanceTimersByTimeAsync(0);
        file.type();
        harness.saver.handleFocusLost();
        await vi.advanceTimersByTimeAsync(0);
        expect(harness.saves).toHaveLength(1);
        release();
        await vi.advanceTimersByTimeAsync(0);
        expect(harness.saves).toHaveLength(2);
    });
});
