import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, open } from "@tauri-apps/plugin-dialog";
import type { SearchOptions } from "../core/text-search";
import type {
    Backend,
    OpenRequest,
    CopyReport,
    DeleteReport,
    DirEntry,
    ExtensionBackend,
    InstalledExtensionRecord,
    ResizeDirection,
    SystemBackend,
    TerminalBackend,
    TerminalEvent,
    UpdateSupport,
    WindowControls,
    WorkspaceBackend,
    WorkspaceSearchResult,
} from "./backend";
import type { PlatformInfo } from "./platform";

/*
    Calls into the Rust side (src-tauri). Command names and argument shapes must stay in sync
    with the #[tauri::command] functions registered in src-tauri/src/lib.rs.
*/

function createWorkspaceBackend(platform: PlatformInfo): WorkspaceBackend {
    return {
        defaultWorkspace: () => (platform.mobile ? invoke<string>("workspace_default_root") : Promise.resolve(null)),
        openWorkspace: (path) => invoke<string>("workspace_open", { path }),
        pickFolder: async () => {
            // Android's picker answers with a folder path the Rust side has mapped from its tree URI.
            if (platform.mobile) {
                return invoke<string | null>("storage_pick_folder");
            }
            const selected = await open({ directory: true, multiple: false, recursive: true, title: "Open Folder" });
            return typeof selected === "string" ? selected : null;
        },
        storage: {
            required: platform.mobile,
            granted: () => invoke<boolean>("storage_access"),
            request: () => invoke<boolean>("storage_request_access"),
        },
        canPickFiles: !platform.mobile,
        pickFile: async (startFolder) => {
            // Android's picker returns content URIs, which the file commands cannot read.
            if (platform.mobile) {
                return null;
            }
            const selected = await open({ directory: false, multiple: false, title: "Open File", ...(startFolder === null ? {} : { defaultPath: startFolder }) });
            return typeof selected === "string" ? selected : null;
        },
        readDir: (path) => invoke<DirEntry[]>("fs_read_dir", { path }),
        readFile: (path) => invoke<string>("fs_read_file", { path }),
        // The command answers with a raw response, which arrives as an ArrayBuffer.
        readBytes: async (path) => new Uint8Array(await invoke<ArrayBuffer>("fs_read_bytes", { path })),
        writeFile: (path, contents) => invoke<void>("fs_write_file", { path, contents }),
        createFile: (path) => invoke<void>("fs_create_file", { path }),
        createDir: (path) => invoke<void>("fs_create_dir", { path }),
        moveEntry: (from, to) => invoke<void>("fs_move", { from, to }),
        copyEntry: (from, to) => invoke<CopyReport>("fs_copy", { from, to }),
        deleteEntry: (path, permanent) => invoke<DeleteReport>("fs_delete", { path, permanent }),
        usesTrash: !platform.mobile,
        canReveal: !platform.mobile,
        revealEntry: (path) => invoke<void>("fs_reveal", { path }),
        watchFolders: (paths) => invoke<void>("fs_watch", { folders: paths }),
        onFoldersChanged: (listener) => {
            // Mirrors FOLDERS_CHANGED_EVENT in src-tauri/src/watcher.rs.
            listen<string[]>("workspace://folders-changed", (event) => listener(event.payload)).catch((error: unknown) => {
                console.error("Syntext could not listen for folder changes.", error);
            });
        },
        listFiles: (limit) => invoke<string[]>("workspace_list_files", { limit }),
        search: (options: SearchOptions, maxMatches: number) => invoke<WorkspaceSearchResult>("workspace_search", { options, maxMatches }),
    };
}

function createExtensionBackend(platform: PlatformInfo): ExtensionBackend {
    return {
        canInstallFolder: !platform.mobile,
        list: () => invoke<InstalledExtensionRecord[]>("extensions_list"),
        readFile: (extensionId, relativePath) => invoke<string>("extensions_read_file", { extensionId, relativePath }),
        // Sent as the raw request body so a large archive is not encoded as a JSON number array.
        installZip: (bytes) => invoke<InstalledExtensionRecord>("extensions_install_zip", bytes),
        installFolder: (path) => invoke<InstalledExtensionRecord>("extensions_install_folder", { path }),
        pickFolder: async () => {
            if (platform.mobile) {
                return null;
            }
            const selected = await open({ directory: true, multiple: false, title: "Install Extension From Folder" });
            return typeof selected === "string" ? selected : null;
        },
        uninstall: (extensionId) => invoke<void>("extensions_uninstall", { extensionId }),
    };
}

function createTerminalBackend(platform: PlatformInfo): TerminalBackend {
    return {
        available: !platform.mobile,
        spawn: (cwd, cols, rows, onEvent: (event: TerminalEvent) => void) => {
            const channel = new Channel<TerminalEvent>(onEvent);
            return invoke<number>("terminal_spawn", { cwd, cols, rows, onEvent: channel });
        },
        write: (id, data) => invoke<void>("terminal_write", { id, data }),
        resize: (id, cols, rows) => invoke<void>("terminal_resize", { id, cols, rows }),
        kill: (id) => invoke<void>("terminal_kill", { id }),
    };
}

function createWindowControls(platform: PlatformInfo): WindowControls {
    const appWindow = getCurrentWindow();
    return {
        available: !platform.mobile,
        minimize: () => appWindow.minimize(),
        toggleMaximize: () => appWindow.toggleMaximize(),
        close: () => appWindow.close(),
        startResize: (direction: ResizeDirection) => appWindow.startResizeDragging(direction),
        isMaximized: () => appWindow.isMaximized(),
        onResized: (listener) => {
            void appWindow.onResized(() => listener());
        },
        setZoom: (factor) => getCurrentWebview().setZoom(factor),
        onCloseRequested: (shouldClose) => {
            void appWindow.onCloseRequested(async (event) => {
                if (!(await shouldClose())) {
                    event.preventDefault();
                }
            });
        },
    };
}

function createSystemBackend(): SystemBackend {
    return {
        takeOpenRequest: () => invoke<OpenRequest | null>("app_take_open_request"),
        updateSupport: () => invoke<UpdateSupport>("update_support"),
        installNativeUpdate: () => invoke<boolean>("update_install_native"),
        installApkUpdate: (url, fileName) => invoke<void>("update_install_apk", { url, fileName }),
        openReleasePage: (url) => invoke<void>("update_open_release_page", { url }),
    };
}

export function createTauriBackend(platform: PlatformInfo): Backend {
    return {
        workspace: createWorkspaceBackend(platform),
        extensions: createExtensionBackend(platform),
        terminal: createTerminalBackend(platform),
        window: createWindowControls(platform),
        dialogs: { confirm: (message, title) => ask(message, { title, kind: "warning" }) },
        system: createSystemBackend(),
    };
}
