import { Emitter } from "../core/emitter";
import { basename, dirname, joinPath, validateEntryName } from "../core/paths";
import type { CopyReport, DeleteReport, DirEntry, StorageAccess, WorkspaceBackend } from "../platform/backend";
import type { Settings } from "../app/settings";
import { compileNameMatcher, isHiddenPath, type NameMatcher } from "../core/name-pattern";

// Quick Open and navigation list at most this many files.
const FILE_LIST_LIMIT = 20_000;

export interface EntryMove {
    from: string;
    to: string;
}

// The open folder, its file listing and the file operations the explorer offers.
export class WorkspaceService {
    private currentRoot: string | null = null;
    private fileList: Promise<string[]> | null = null;
    private isHiddenName: NameMatcher;

    readonly onDidChangeRoot = new Emitter<string | null>();
    // Fired with the folder whose contents changed.
    readonly onDidChangeFiles = new Emitter<string>();
    // Fired after an entry was moved or renamed, so open files can follow it.
    readonly onDidMoveEntry = new Emitter<EntryMove>();
    // Fired after an entry was deleted, with its path.
    readonly onDidDeleteEntry = new Emitter<string>();
    // Fired when the list of hidden files and folders changed, so views can list again.
    readonly onDidChangeHiddenEntries = new Emitter<void>();

    constructor(
        private readonly backend: WorkspaceBackend,
        private readonly settings: Settings,
    ) {
        this.isHiddenName = compileNameMatcher(settings.get("hiddenEntries"));
        settings.onDidChange.on((key) => {
            if (key === "hiddenEntries") {
                this.isHiddenName = compileNameMatcher(settings.get("hiddenEntries"));
                this.onDidChangeHiddenEntries.emit();
            }
        });
        backend.onFoldersChanged((folders) => {
            this.fileList = null;
            for (const folder of folders) {
                this.onDidChangeFiles.emit(folder);
            }
        });
    }

    get usesTrash(): boolean {
        return this.backend.usesTrash;
    }

    get canReveal(): boolean {
        return this.backend.canReveal;
    }

    get root(): string | null {
        return this.currentRoot;
    }

    async open(path: string): Promise<void> {
        const root = await this.backend.openWorkspace(path);
        this.currentRoot = root;
        this.fileList = null;
        this.settings.addRecentFolder(root);
        if (this.settings.get("folderClosed")) {
            this.settings.set("folderClosed", false);
        }
        this.onDidChangeRoot.emit(root);
    }

    // Leaves the open folder. The caller closes its files first. Remembered so the next launch starts empty.
    close(): void {
        if (this.currentRoot === null) {
            return;
        }
        this.currentRoot = null;
        this.fileList = null;
        this.settings.set("folderClosed", true);
        this.onDidChangeRoot.emit(null);
        // Nothing is shown from the old folder any more, so changes there need no watching.
        this.backend.watchFolders([]).catch((error: unknown) => console.warn("Could not stop watching the closed folder:", error));
    }

    // Raw bytes of a file in the open folder, for the picture, PDF and document viewers.
    readBytes(path: string): Promise<Uint8Array> {
        return this.backend.readBytes(path);
    }

    pickFolder(): Promise<string | null> {
        return this.backend.pickFolder();
    }

    get storage(): StorageAccess {
        return this.backend.storage;
    }

    get canPickFiles(): boolean {
        return this.backend.canPickFiles;
    }

    pickFile(): Promise<string | null> {
        return this.backend.pickFile(this.currentRoot);
    }

    defaultFolder(): Promise<string | null> {
        return this.backend.defaultWorkspace();
    }

    async readDir(path: string): Promise<DirEntry[]> {
        const entries = await this.backend.readDir(path);
        const isHidden = this.isHiddenName;
        return entries.filter((entry) => !isHidden(entry.name)).sort((left, right) => {
            if (left.kind !== right.kind) {
                return left.kind === "directory" ? -1 : 1;
            }
            return left.name.localeCompare(right.name, undefined, { sensitivity: "base", numeric: true });
        });
    }

    async files(): Promise<string[]> {
        const root = this.currentRoot;
        if (root === null) {
            return [];
        }
        this.fileList ??= this.backend.listFiles(FILE_LIST_LIMIT).catch((error: unknown) => {
            this.fileList = null;
            throw error;
        });
        const isHidden = this.isHiddenName;
        return (await this.fileList).filter((path) => !isHiddenPath(root, path, isHidden));
    }

    async createFile(folder: string, name: string): Promise<string> {
        const path = this.childPath(folder, name);
        await this.backend.createFile(path);
        this.afterChange(folder);
        return path;
    }

    async createFolder(folder: string, name: string): Promise<string> {
        const path = this.childPath(folder, name);
        await this.backend.createDir(path);
        this.afterChange(folder);
        return path;
    }

    // Renames an entry in place and returns its new path.
    async rename(path: string, name: string): Promise<string> {
        const target = this.childPath(dirname(path), name);
        if (target !== path) {
            await this.move(path, target);
        }
        return target;
    }

    // Moves an entry into another folder, keeping its name, and returns its new path.
    async moveInto(path: string, folder: string): Promise<string> {
        const target = joinPath(folder, basename(path));
        await this.move(path, target);
        return target;
    }

    async copy(from: string, to: string): Promise<CopyReport> {
        const report = await this.backend.copyEntry(from, to);
        this.afterChange(dirname(to));
        return report;
    }

    async delete(path: string, permanent: boolean): Promise<DeleteReport> {
        const report = await this.backend.deleteEntry(path, permanent);
        this.afterChange(dirname(path));
        this.onDidDeleteEntry.emit(path);
        return report;
    }

    reveal(path: string): Promise<void> {
        return this.backend.revealEntry(path);
    }

    // Watches exactly these folders for changes made outside Syntext.
    watch(folders: readonly string[]): Promise<void> {
        return this.backend.watchFolders(folders);
    }

    private async move(from: string, to: string): Promise<void> {
        await this.backend.moveEntry(from, to);
        this.afterChange(dirname(from));
        if (dirname(to) !== dirname(from)) {
            this.afterChange(dirname(to));
        }
        this.onDidMoveEntry.emit({ from, to });
    }

    private childPath(folder: string, name: string): string {
        const problem = validateEntryName(name);
        if (problem !== null) {
            throw new Error(problem);
        }
        return joinPath(folder, name.trim());
    }

    private afterChange(folder: string): void {
        this.fileList = null;
        this.onDidChangeFiles.emit(folder);
    }
}
