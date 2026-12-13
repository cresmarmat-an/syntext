import { ChangeSet } from "@codemirror/state";
import { Emitter } from "../core/emitter";
import { isSameOrInside, rebasePath } from "../core/paths";
import type { ExtensionService } from "../extensions/extension-service";
import type { WorkspaceBackend } from "../platform/backend";
import { DocumentSession, type LineEnding } from "./document-session";
import { saveCleanupChanges, type SaveCleanupOptions } from "./save-cleanup";

// Settings that shape how files are opened and saved, read each time they are needed.
export interface DocumentPreferences {
    newFileLineEnding(): LineEnding;
    saveCleanup(): SaveCleanupOptions;
}

/*
    Why a file is being saved. Auto save after a pause in typing skips the cleanup, so trimming
    never removes a space the user just typed and is about to follow with a word.
*/
export type SaveReason = "explicit" | "afterDelay" | "focusChange";

/*
    Opens each file once and hands the same session to every editor that shows it.
    Sessions are dropped when the last editor showing them closes.
*/
export class DocumentManager {
    private readonly sessions = new Map<string, DocumentSession>();
    private readonly opening = new Map<string, Promise<DocumentSession>>();

    readonly onDidOpen = new Emitter<DocumentSession>();
    readonly onDidClose = new Emitter<DocumentSession>();
    readonly onDidSave = new Emitter<DocumentSession>();
    readonly onDidChangeDirty = new Emitter<DocumentSession>();
    readonly onDidChangePath = new Emitter<DocumentSession>();

    constructor(
        private readonly backend: WorkspaceBackend,
        private readonly extensions: ExtensionService,
        private readonly preferences: DocumentPreferences,
    ) {
        extensions.onDidChange.on(() => this.redetectLanguages());
    }

    get(path: string): DocumentSession | undefined {
        return this.sessions.get(path);
    }

    all(): DocumentSession[] {
        return [...this.sessions.values()];
    }

    dirtySessions(): DocumentSession[] {
        return this.all().filter((session) => session.isDirty);
    }

    open(path: string): Promise<DocumentSession> {
        const existing = this.sessions.get(path);
        if (existing !== undefined) {
            return Promise.resolve(existing);
        }
        const pending = this.opening.get(path);
        if (pending !== undefined) {
            return pending;
        }
        const loading = this.load(path).finally(() => this.opening.delete(path));
        this.opening.set(path, loading);
        return loading;
    }

    async save(session: DocumentSession, reason: SaveReason = "explicit"): Promise<void> {
        if (reason !== "afterDelay") {
            this.cleanUpBeforeSave(session);
        }
        const snapshot = session.doc;
        await this.backend.writeFile(session.path, session.textOf(snapshot));
        session.markSaved(snapshot);
        this.onDidSave.emit(session);
    }

    async saveAll(reason: SaveReason = "explicit"): Promise<void> {
        for (const session of this.dirtySessions()) {
            await this.save(session, reason);
        }
    }

    private cleanUpBeforeSave(session: DocumentSession): void {
        const doc = session.doc;
        const changes = saveCleanupChanges(doc, this.preferences.saveCleanup());
        if (changes.length > 0) {
            session.applyChanges(ChangeSet.of(changes, doc.length));
        }
    }

    // Open files inside a deleted or moved entry, which is either one file or a folder.
    sessionsUnder(path: string): DocumentSession[] {
        return this.all().filter((session) => isSameOrInside(path, session.path));
    }

    // Keeps open files attached to their new paths after an entry was moved or renamed.
    followMove(from: string, to: string): void {
        for (const session of this.sessionsUnder(from)) {
            this.sessions.delete(session.path);
            session.relocate(rebasePath(session.path, from, to));
            this.sessions.set(session.path, session);
            session.setLanguage(this.extensions.languages.detectLanguage(session.path, session.doc.line(1).text));
            this.onDidChangePath.emit(session);
        }
    }

    // Called when an editor stops showing the session; the last one closes it.
    release(session: DocumentSession): void {
        if (session.replicaCount === 0 && this.sessions.get(session.path) === session) {
            this.sessions.delete(session.path);
            this.onDidClose.emit(session);
        }
    }

    private async load(path: string): Promise<DocumentSession> {
        const text = await this.backend.readFile(path);
        const newline = text.indexOf("\n");
        const firstLine = newline < 0 ? text : text.slice(0, newline);
        const session = new DocumentSession(path, text, this.extensions.languages.detectLanguage(path, firstLine), this.preferences.newFileLineEnding());
        session.onDidChangeDirty.on(() => this.onDidChangeDirty.emit(session));
        this.sessions.set(path, session);
        this.onDidOpen.emit(session);
        return session;
    }

    private redetectLanguages(): void {
        for (const session of this.sessions.values()) {
            session.setLanguage(this.extensions.languages.detectLanguage(session.path, session.doc.line(1).text));
        }
    }
}
