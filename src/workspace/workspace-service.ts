import { Emitter } from "../core/emitter";
import { joinPath, validateEntryName } from "../core/paths";
import type { DirEntry, WorkspaceBackend } from "../platform/backend";
import type { Settings } from "../app/settings";

// Quick Open and navigation list at most this many files.
const FILE_LIST_LIMIT = 20_000;

// The open folder, its file listing and file creation.
export class WorkspaceService {
    private currentRoot: string | null = null;
    private fileList: Promise<string[]> | null = null;

    readonly onDidChangeRoot = new Emitter<string | null>();
    // Fired with the folder whose contents changed.
    readonly onDidChangeFiles = new Emitter<string>();

    constructor(
        private readonly backend: WorkspaceBackend,
        private readonly settings: Settings,
    ) {}

    get root(): string | null {
        return this.currentRoot;
    }

    async open(path: string): Promise<void> {
        const root = await this.backend.openWorkspace(path);
        this.currentRoot = root;
        this.fileList = null;
        this.settings.addRecentFolder(root);
        this.onDidChangeRoot.emit(root);
    }

    pickFolder(): Promise<string | null> {
        return this.backend.pickFolder();
    }

    defaultFolder(): Promise<string | null> {
        return this.backend.defaultWorkspace();
    }

    async readDir(path: string): Promise<DirEntry[]> {
        const entries = await this.backend.readDir(path);
        return entries.sort((left, right) => {
            if (left.kind !== right.kind) {
                return left.kind === "directory" ? -1 : 1;
            }
            return left.name.localeCompare(right.name, undefined, { sensitivity: "base", numeric: true });
        });
    }

    files(): Promise<string[]> {
        if (this.currentRoot === null) {
            return Promise.resolve([]);
        }
        this.fileList ??= this.backend.listFiles(FILE_LIST_LIMIT).catch((error: unknown) => {
            this.fileList = null;
            throw error;
        });
        return this.fileList;
    }

    async createFile(folder: string, name: string): Promise<string> {
        const path = this.childPath(folder, name);
        await this.backend.createFile(path);
        this.afterCreate(folder);
        return path;
    }

    async createFolder(folder: string, name: string): Promise<string> {
        const path = this.childPath(folder, name);
        await this.backend.createDir(path);
        this.afterCreate(folder);
        return path;
    }

    private childPath(folder: string, name: string): string {
        const problem = validateEntryName(name);
        if (problem !== null) {
            throw new Error(problem);
        }
        return joinPath(folder, name.trim());
    }

    private afterCreate(folder: string): void {
        this.fileList = null;
        this.onDidChangeFiles.emit(folder);
    }
}
