import type { LineMatch, SearchOptions } from "../core/text-search";

export interface DirEntry {
    name: string;
    path: string;
    kind: "file" | "directory";
}

export interface FileMatches {
    path: string;
    matches: LineMatch[];
}

export interface WorkspaceSearchResult {
    files: FileMatches[];
    // True when the match or file limit cut the search short.
    truncated: boolean;
}

export interface CopyReport {
    // Links the platform could not recreate in the copy (Windows without extra privileges).
    skippedLinks: number;
}

export interface DeleteReport {
    // False when the entry was removed for good instead of going to the system trash.
    trashed: boolean;
}

export interface StorageAccess {
    // True where folders outside the app need the user's permission first (Android).
    readonly required: boolean;
    granted(): Promise<boolean>;
    // Opens the system's permission screen. Resolves with whether access was granted.
    request(): Promise<boolean>;
}

export interface WorkspaceBackend {
    // Folder a phone opens by default, inside the app's own storage. Null on desktop.
    defaultWorkspace(): Promise<string | null>;
    // Validates the folder and makes it the root every other call is confined to.
    openWorkspace(path: string): Promise<string>;
    pickFolder(): Promise<string | null>;
    readonly storage: StorageAccess;
    // False where no file picker can return a readable path (phones, the browser preview).
    readonly canPickFiles: boolean;
    // Native file picker starting in `startFolder`. Null when cancelled or unavailable.
    pickFile(startFolder: string | null): Promise<string | null>;
    readDir(path: string): Promise<DirEntry[]>;
    readFile(path: string): Promise<string>;
    // The raw bytes of any file, for the viewers (PDF, pictures, documents).
    readBytes(path: string): Promise<Uint8Array>;
    writeFile(path: string, contents: string): Promise<void>;
    createFile(path: string): Promise<void>;
    createDir(path: string): Promise<void>;
    // Move or rename; refuses to overwrite an existing entry.
    moveEntry(from: string, to: string): Promise<void>;
    copyEntry(from: string, to: string): Promise<CopyReport>;
    deleteEntry(path: string, permanent: boolean): Promise<DeleteReport>;
    // True where deletes go to a system trash that can restore them.
    readonly usesTrash: boolean;
    // True where the system file manager can be opened at a file (desktop only).
    readonly canReveal: boolean;
    revealEntry(path: string): Promise<void>;
    // Replaces the set of folders watched for outside changes.
    watchFolders(paths: readonly string[]): Promise<void>;
    // Called with the folders whose contents changed outside the app.
    onFoldersChanged(listener: (folders: string[]) => void): void;
    listFiles(limit: number): Promise<string[]>;
    search(options: SearchOptions, maxMatches: number): Promise<WorkspaceSearchResult>;
}

export interface InstalledExtensionRecord {
    id: string;
    // Contents of the extension's extension.json.
    manifest: string;
}

export interface ExtensionBackend {
    // Folder installs need a native folder picker, which Android does not offer.
    readonly canInstallFolder: boolean;
    list(): Promise<InstalledExtensionRecord[]>;
    readFile(extensionId: string, relativePath: string): Promise<string>;
    installZip(bytes: Uint8Array): Promise<InstalledExtensionRecord>;
    installFolder(path: string): Promise<InstalledExtensionRecord>;
    pickFolder(): Promise<string | null>;
    uninstall(extensionId: string): Promise<void>;
}

export type TerminalEvent = { kind: "data"; data: string } | { kind: "exit"; code: number | null };

export interface TerminalBackend {
    readonly available: boolean;
    spawn(cwd: string | null, cols: number, rows: number, onEvent: (event: TerminalEvent) => void): Promise<number>;
    write(id: number, data: string): Promise<void>;
    resize(id: number, cols: number, rows: number): Promise<void>;
    kill(id: number): Promise<void>;
}

export interface WindowControls {
    readonly available: boolean;
    minimize(): Promise<void>;
    toggleMaximize(): Promise<void>;
    close(): Promise<void>;
    startResize(direction: ResizeDirection): Promise<void>;
    isMaximized(): Promise<boolean>;
    onResized(listener: () => void): void;
    // Scales everything in the window; 1 is normal size. Only where `available` is true.
    setZoom(factor: number): Promise<void>;
    /*
        Asked before the window closes, whatever closed it (title bar button, keyboard, OS).
        Resolving false keeps the window open.
    */
    onCloseRequested(shouldClose: () => Promise<boolean>): void;
}

export type ResizeDirection = "North" | "South" | "East" | "West" | "NorthEast" | "NorthWest" | "SouthEast" | "SouthWest";

export interface Dialogs {
    confirm(message: string, title: string): Promise<boolean>;
}

// A file the system asked Syntext to open, as "Open with" or a double click.
export interface OpenRequest {
    path: string;
    // True when Syntext opened a copy because the original was out of its reach (Android).
    copied: boolean;
    // True when storage access would let Syntext edit the original instead of a copy.
    needsAccess: boolean;
}

/*
    How this build installs updates: the signed updater ("native"), the Android installer
    ("apk"), or only by opening the release page for an unsigned desktop build.
*/
export type UpdateInstaller = "native" | "apk" | "releasePage";

export interface UpdateSupport {
    currentVersion: string;
    // "owner/name" of the GitHub repository releases come from, or null when the build names none.
    repository: string | null;
    installer: UpdateInstaller;
}

export interface SystemBackend {
    // The file the system passed to Syntext, once; null when there is none.
    takeOpenRequest(): Promise<OpenRequest | null>;
    // Null where Syntext cannot update itself (the browser preview).
    updateSupport(): Promise<UpdateSupport | null>;
    // Installs the newest signed release and restarts. False when the release has no update for this system.
    installNativeUpdate(): Promise<boolean>;
    // Downloads a release APK and opens Android's installer for it.
    installApkUpdate(url: string, fileName: string): Promise<void>;
    openReleasePage(url: string): Promise<void>;
}

export interface Backend {
    workspace: WorkspaceBackend;
    extensions: ExtensionBackend;
    terminal: TerminalBackend;
    window: WindowControls;
    dialogs: Dialogs;
    system: SystemBackend;
}
