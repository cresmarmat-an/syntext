import { Annotation, Text, Transaction, type ChangeSet } from "@codemirror/state";
import { Emitter } from "../core/emitter";

export type LineEnding = "\n" | "\r\n";

// The line ending a file already uses, or null when it has no line break.
export function detectLineEnding(text: string): LineEnding | null {
    if (text.includes("\r\n")) {
        return "\r\n";
    }
    return /[\r\n]/.test(text) ? "\n" : null;
}

// Marks transactions that replay an edit made in another editor showing the same file.
export const peerEdit = Annotation.define<boolean>();

// Something that holds an editor state for this document: an open view or a background tab.
export interface DocumentReplica {
    applyPeerChanges(changes: ChangeSet): void;
}

/*
    One open file. Several editors (split views, background tabs) can show it; each keeps its
    own selection and undo history, and edits are forwarded between them so the text stays
    identical. The session tracks the saved text to know whether the file is dirty.
*/
export class DocumentSession {
    private currentDoc: Text;
    private savedDoc: Text;
    // Files keep the line endings they have; a file with no line break yet takes the default.
    readonly lineEnding: LineEnding;
    private dirty = false;
    private contentVersion = 0;
    private readonly replicas = new Set<DocumentReplica>();

    readonly onDidChangeDirty = new Emitter<boolean>();
    readonly onDidChangeContent = new Emitter<void>();
    readonly onDidChangeLanguage = new Emitter<string>();
    // Fired when the file was moved or renamed on disk.
    readonly onDidChangePath = new Emitter<string>();

    constructor(
        private currentPath: string,
        text: string,
        private language: string,
        defaultLineEnding: LineEnding = "\n",
    ) {
        this.lineEnding = detectLineEnding(text) ?? defaultLineEnding;
        this.currentDoc = Text.of(text.split(/\r\n?|\n/));
        this.savedDoc = this.currentDoc;
    }

    get path(): string {
        return this.currentPath;
    }

    // Points the session at the file's new location; the text and undo history stay.
    relocate(path: string): void {
        if (path !== this.currentPath) {
            this.currentPath = path;
            this.onDidChangePath.emit(path);
        }
    }

    get doc(): Text {
        return this.currentDoc;
    }

    get isDirty(): boolean {
        return this.dirty;
    }

    get version(): number {
        return this.contentVersion;
    }

    get languageId(): string {
        return this.language;
    }

    setLanguage(languageId: string): void {
        if (languageId !== this.language) {
            this.language = languageId;
            this.onDidChangeLanguage.emit(languageId);
        }
    }

    attach(replica: DocumentReplica): () => void {
        this.replicas.add(replica);
        return () => this.replicas.delete(replica);
    }

    get replicaCount(): number {
        return this.replicas.size;
    }

    // Called by the replica that produced the edit; every other replica receives it.
    recordEdit(source: DocumentReplica, transaction: Transaction): void {
        this.currentDoc = transaction.newDoc;
        this.contentVersion++;
        for (const replica of this.replicas) {
            if (replica !== source) {
                replica.applyPeerChanges(transaction.changes);
            }
        }
        this.updateDirty();
        this.onDidChangeContent.emit();
    }

    /*
        Applies an edit that no editor made, such as a workspace-wide replace. Every replica
        receives it as a peer edit, so it is not part of any editor's undo history.
    */
    applyChanges(changes: ChangeSet): void {
        this.currentDoc = changes.apply(this.currentDoc);
        this.contentVersion++;
        for (const replica of this.replicas) {
            replica.applyPeerChanges(changes);
        }
        this.updateDirty();
        this.onDidChangeContent.emit();
    }

    // File contents of a snapshot of this document, with the file's own line endings.
    textOf(doc: Text): string {
        return doc.sliceString(0, doc.length, this.lineEnding);
    }

    markSaved(savedDoc: Text): void {
        this.savedDoc = savedDoc;
        this.updateDirty();
    }

    private updateDirty(): void {
        // Comparing lengths first skips the full comparison for almost every keystroke.
        const dirty = this.currentDoc.length !== this.savedDoc.length || !this.currentDoc.eq(this.savedDoc);
        if (dirty !== this.dirty) {
            this.dirty = dirty;
            this.onDidChangeDirty.emit(dirty);
        }
    }
}
