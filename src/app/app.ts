import onigWasmUrl from "vscode-oniguruma/release/onig.wasm?url";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { basename } from "../core/paths";
import { EditorArea } from "../editor/editor-area";
import type { EditorGroupHost } from "../editor/editor-group";
import { baseEditorExtensions, type EditorPreferences } from "../editor/editor-setup";
import { buildLanguageSupport } from "../editor/language-support";
import { SymbolService } from "../editor/symbol-service";
import { TextMateEngine, type GrammarProvider } from "../editor/textmate/engine";
import { errorMessage, ExtensionService } from "../extensions/extension-service";
import { ExtensionHost, type ExtensionHostEditor } from "../extensions/host/extension-host";
import { bindAndroidBackButton } from "../platform/android-back-button";
import type { Backend, OpenRequest } from "../platform/backend";
import { createMemoryBackend } from "../platform/memory-backend";
import { detectPlatform, type PlatformInfo } from "../platform/platform";
import { createTauriBackend } from "../platform/tauri-backend";
import { DesktopShell } from "../shell/desktop-shell";
import { MobileShell } from "../shell/mobile-shell";
import type { Shell } from "../shell/shell";
import { backStack } from "../ui/back-stack";
import { h } from "../ui/dom";
import { FileIconProvider } from "../ui/file-icons";
import { showChoice } from "../ui/modal";
import { ExtensionsPanel } from "../ui/panels/extensions-panel";
import { ExplorerView } from "../ui/panels/explorer-view";
import { OutlineView } from "../ui/panels/outline-view";
import { OutputView } from "../ui/panels/output-view";
import { SearchView } from "../ui/panels/search-view";
import { TerminalPanel } from "../ui/panels/terminal-panel";
import { QuickInput } from "../ui/quick-input";
import { SettingsView } from "../ui/settings/settings-view";
import { StartActions } from "../ui/start-actions";
import { Statusbar } from "../ui/statusbar";
import { Titlebar } from "../ui/titlebar";
import { Toasts, type ToastAction, type ToastKind } from "../ui/toast";
import { WelcomeView } from "../ui/welcome";
import { resizeHandles } from "../ui/window-frame";
import { AutoSaver } from "../workspace/auto-saver";
import { DocumentManager } from "../workspace/document-manager";
import type { DocumentSession } from "../workspace/document-session";
import { WorkspaceService } from "../workspace/workspace-service";
import { CommandRegistry } from "./command-registry";
import { installEditorZoom } from "./editor-zoom";
import { openFileWithFolder, registerBuiltinCommands, registerExtensionCommands, type CommandContext } from "./commands";
import { OpenFilesTracker } from "./open-files-tracker";
import { OutputLog } from "./output-log";
import { QuickOpen } from "./quick-open";
import { Settings } from "./settings";
import { ThemeService } from "./theme-service";
import { UpdateService } from "./update-service";

// Shortcuts that still reach Syntext while a terminal has focus; every other key goes to the shell.
const TERMINAL_PASSTHROUGH_COMMANDS = new Set([
    "workbench.commandPalette",
    "workbench.commandPaletteAlternate",
    "workbench.quickOpen",
    "view.toggleTerminal",
    "view.togglePanel",
    "view.toggleFiles",
    "view.toggleExtensions",
    "view.showSearch",
    "view.showExplorer",
    "view.showOutput",
]);

interface Services {
    platform: PlatformInfo;
    backend: Backend;
    settings: Settings;
    extensions: ExtensionService;
    engine: TextMateEngine;
    icons: FileIconProvider;
    themes: ThemeService;
    documents: DocumentManager;
    workspace: WorkspaceService;
    symbols: SymbolService;
    commands: CommandRegistry;
    output: OutputLog;
    notify(message: string, kind?: ToastKind): void;
    // A notification with buttons that stays until it is answered or closed.
    notifyWithActions(message: string, actions: readonly ToastAction[]): void;
    reportError(message: string, error: unknown): void;
}

// Builds the workbench into `root` and loads extensions and the theme.
export async function startApp(root: HTMLElement): Promise<void> {
    const platform = detectPlatform();
    const isMac = platform.os === "macos";
    const backend = platform.native ? createTauriBackend(platform) : createMemoryBackend();
    const settings = new Settings(window.localStorage);
    const toasts = new Toasts(document.body);
    // Every notification is also kept in the Output panel, so a toast that faded can be read again.
    const output = new OutputLog();
    const notify = (message: string, kind: ToastKind = "info"): void => {
        output.append(message, kind);
        toasts.show(message, kind);
    };
    const notifyWithActions = (message: string, actions: readonly ToastAction[]): void => {
        output.append(message, "info");
        toasts.showActions(message, actions);
    };
    const reportError = (message: string, error: unknown): void => {
        console.error(message, error);
        notify(`${message} ${errorMessage(error)}`, "error");
    };

    const extensions = new ExtensionService(backend.extensions, settings.get("disabledExtensions"), (ids) => settings.set("disabledExtensions", ids));
    const grammars: GrammarProvider = {
        loadRawGrammar: (scopeName) => extensions.loadRawGrammar(scopeName),
        injectionsFor: (scopeName) => extensions.languages.injectionsFor(scopeName),
    };
    const engine = TextMateEngine.create(() => fetch(onigWasmUrl), grammars);
    engine.onDidFailToLoad.on(({ scopeName, error }) => notify(`Could not load grammar ${scopeName}: ${errorMessage(error)}`, "warning"));
    extensions.onDidSkipFile.on((message) => notify(message, "warning"));
    // Grammars may have been added or removed, so compiled grammars are dropped.
    extensions.onDidChange.on(() => engine.setProvider(grammars));
    const icons = new FileIconProvider();
    const themes = new ThemeService(extensions, engine, settings, icons);
    themes.onDidFail.on((message) => notify(message, "warning"));
    const documents = new DocumentManager(backend.workspace, extensions, {
        newFileLineEnding: () => (settings.get("newFileLineEnding") === "crlf" ? "\r\n" : "\n"),
        saveCleanup: () => ({ trimTrailingWhitespace: settings.get("trimTrailingWhitespace"), insertFinalNewline: settings.get("insertFinalNewline") }),
    });
    const workspace = new WorkspaceService(backend.workspace, settings);
    startAutoSave(settings, documents, reportError);
    const symbols = new SymbolService(engine, extensions);
    const commands = new CommandRegistry(isMac);
    commands.setKeybindingOverrides(settings.get("keybindings"));
    settings.onDidChange.on((key) => {
        if (key === "keybindings") {
            commands.setKeybindingOverrides(settings.get("keybindings"));
        }
    });
    commands.onDidFail.on(({ id, error }) => reportError(`Command "${id}" failed.`, error));

    applyPlatformClasses(platform, backend);
    applyEditorFont(settings);
    applyWindowZoom(settings, backend, reportError);
    applyCornerRoundness(settings);
    settings.onDidChange.on((key) => {
        if (key === "uiZoom") {
            applyWindowZoom(settings, backend, reportError);
        } else if (key === "cornerRoundness") {
            applyCornerRoundness(settings);
        }
    });

    const workbench = buildWorkbench(root, { platform, backend, settings, extensions, engine, icons, themes, documents, workspace, symbols, commands, output, notify, notifyWithActions, reportError }, isMac);

    try {
        await extensions.loadInstalled();
    } catch (error: unknown) {
        reportError("Installed extensions could not be loaded.", error);
    }
    await themes.applyAll();
    // Languages come from extensions, so files open once those are loaded.
    if (!(await workbench.openRequestedFile())) {
        await workbench.reopenLastFolder();
    }
    void workbench.updates.checkOnLaunch();
    // Android hands a running app new files by bringing it back to the front.
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            void workbench.openRequestedFile();
        }
    });
}

function isTerminalClipboardKey(event: KeyboardEvent): boolean {
    const inTerminal = event.target instanceof Element && event.target.closest(".xterm") !== null;
    return inTerminal && event.ctrlKey && event.shiftKey && !event.altKey && (event.code === "KeyC" || event.code === "KeyV");
}

interface Workbench {
    // Opens the most recent folder and its files, or stays on the welcome screen if it is gone.
    reopenLastFolder(): Promise<void>;
    // Opens a file the system passed to Syntext ("Open with"). Resolves false when there was none.
    openRequestedFile(): Promise<boolean>;
    updates: UpdateService;
}

function buildWorkbench(root: HTMLElement, services: Services, isMac: boolean): Workbench {
    const { platform, backend, settings, extensions, engine, icons, themes, documents, workspace, symbols, commands, output, notify, notifyWithActions, reportError } = services;
    const definitions = { documents, symbols, extensions, workspace: backend.workspace };

    const editorHost: EditorGroupHost = {
        documents,
        baseExtensions: () => baseEditorExtensions({ onDefinitionClick: (view, position) => goToDefinitionAt(view, position) }, editorPreferences(settings), isMac),
        buildLanguageSupport: (session) => buildLanguageSupport({ engine, extensions, languageId: session.languageId, path: session.path }),
        fileIcon: (path, languageId) => icons.fileIcon(path, languageId),
        confirmClose: (session) => confirmClose(session),
        readBytes: (path) => workspace.readBytes(path),
        reportError,
        workspaceRoot: () => workspace.root,
        readText: async (path) => documents.get(path)?.doc.toString() ?? new TextDecoder().decode(await workspace.readBytes(path)),
        openFile: (path) => void editors.openFile(path).catch((error: unknown) => reportError(`Could not open ${path}.`, error)),
        // Phones have no keyboard shortcuts to teach, so their empty editor keeps the plain hint.
        createStartActions: () => (platform.mobile ? null : new StartActions(commands)),
    };
    const editors = new EditorArea(editorHost, documents);
    workspace.onDidMoveEntry.on(({ from, to }) => {
        documents.followMove(from, to);
        editors.followMove(from, to);
    });
    workspace.onDidDeleteEntry.on((path) => void editors.closeDeleted(path));
    // Ctrl or Cmd click: the click has focused that editor's group, so the command uses it.
    const goToDefinitionAt = (view: EditorView, position: number): void => {
        view.dispatch({ selection: EditorSelection.cursor(position) });
        commands.execute("navigate.goToDefinition");
    };
    settings.onDidChange.on((key) => {
        if (EDITOR_PREFERENCE_KEYS.has(key)) {
            editors.setPreferences(editorPreferences(settings));
        }
    });

    const explorer = new ExplorerView({
        workspace,
        editors,
        extensions,
        icons,
        reportError,
        notify,
        requestOpenFolder: () => commands.execute("file.openFolder"),
    });
    const search = new SearchView({ workspace, files: backend.workspace, documents, editors, extensions, icons, reportError, notify });
    const outline = new OutlineView({ editors, documents, symbols, reportError });
    const outputView = new OutputView(output);
    const terminal =
        backend.terminal.available && !platform.mobile
            ? new TerminalPanel({
                  backend: backend.terminal,
                  workingDirectory: () => workspace.root,
                  reportError,
                  isAppShortcut: (event) => {
                      const id = commands.commandForKey(event);
                      return id !== null && TERMINAL_PASSTHROUGH_COMMANDS.has(id);
                  },
              })
            : null;
    themes.onDidApplyColors.on(() => terminal?.refreshTheme());
    const extensionsPanel = new ExtensionsPanel({ extensions, reportError, notify });

    const workbench = h("div", { className: `workbench ${platform.mobile ? "mobile" : "desktop"}` });
    installEditorZoom(workbench, {
        fontSize: () => settings.get("fontSize"),
        preview: (size) => keepTopLines(editors, () => setEditorFontSize(size)),
        commit: (size) => settings.set("fontSize", size),
        isZoomModifier: (event) => (isMac ? event.metaKey : event.ctrlKey),
    });
    // Line heights depend on the font, so each editor measures again and keeps its first visible line.
    settings.onDidChange.on((key) => {
        if (key === "fontSize" || key === "editorFontFamily") {
            keepTopLines(editors, () => applyEditorFont(settings));
        }
    });
    const main = h("main", { className: "workbench-main" });
    const applyBreadcrumbs = (): void => {
        workbench.classList.toggle("hide-breadcrumbs", !settings.get("showBreadcrumbs"));
    };
    applyBreadcrumbs();
    settings.onDidChange.on((key) => {
        if (key === "showBreadcrumbs") {
            applyBreadcrumbs();
        }
    });
    const quickInput = new QuickInput(workbench, (error) => reportError("The list could not be shown.", error));
    const statusbar = new Statusbar({ editors, workspace, extensions, commands, settings, output, compact: platform.mobile });

    const updates = new UpdateService({ system: backend.system, settings, notify, confirmRestart: () => confirmQuit(documents, reportError), offerInBackground: notifyWithActions });

    const shell: Shell = platform.mobile
        ? new MobileShell({
              editors,
              commands,
              explorer,
              search,
              outline,
              extensions: extensionsPanel,
              output: outputView,
              statusbar: statusbar.element,
              fileIcon: (path, languageId) => icons.fileIcon(path, languageId),
              workspaceRoot: () => workspace.root,
          })
        : new DesktopShell({ editors, settings, workspace, commands, explorer, search, outline, extensions: extensionsPanel, terminal, output: outputView, updates, reportError });

    const openFiles = new OpenFilesTracker({ settings, workspace, documents, editors, focusRestoredFile: !platform.mobile });
    // Switching folders closes the current files (asking about unsaved ones) and reopens the new folder's.
    const openFolder = async (path: string, reportFailure = true): Promise<void> => {
        if (workspace.root === path) {
            return;
        }
        await openFiles.whilePaused(async () => {
            if (!(await editors.closeAllEditors())) {
                return;
            }
            try {
                await workspace.open(path);
            } catch (error: unknown) {
                if (reportFailure) {
                    reportError(`Could not open ${basename(path)}.`, error);
                } else {
                    console.warn(`Could not reopen ${path}:`, error);
                }
                return;
            }
            await openFiles.restore();
        });
    };

    const closeFolder = async (): Promise<void> => {
        if (workspace.root === null) {
            return;
        }
        await openFiles.whilePaused(async () => {
            if (await editors.closeAllEditors()) {
                workspace.close();
            }
        });
    };

    const quickOpen = new QuickOpen({
        input: quickInput,
        commands,
        workspace,
        editors,
        documents,
        symbols,
        extensions,
        themes,
        icons,
        recentFolders: () => settings.get("recentFolders"),
        openFolder: (path) => openFolder(path),
    });
    const settingsView = new SettingsView({
        settings,
        commands,
        isMac,
        mobile: platform.mobile,
        canZoomWindow: backend.window.available,
        colorThemes: () => extensions.themes().map(({ contribution }) => ({ value: contribution.id, label: contribution.label })),
        iconThemes: () => extensions.iconThemes().map(({ contribution }) => ({ value: contribution.id, label: contribution.label })),
        showExtensionsPanel: () => shell.showSideView("extensions", true),
        updates,
    });
    const context: CommandContext = { commands, settings, settingsView, workspace, documents, editors, extensions, quickOpen, shell, search, definitions, openFolder, closeFolder, notify };
    registerBuiltinCommands(context);
    commands.register({ id: "help.checkForUpdates", title: "Check for Updates", category: "Help", run: () => updates.checkNow() });

    const host = new ExtensionHost(extensions, extensionHostEditor(editors, notify));
    host.onDidFail.on(({ extensionId, message }) => notify(`${extensionId} stopped: ${message}`, "error"));
    let extensionCommands = registerExtensionCommands(commands, extensions, host, notify);
    extensions.onDidChange.on(() => {
        extensionCommands.dispose();
        extensionCommands = registerExtensionCommands(commands, extensions, host, notify);
    });

    const titlebar = new Titlebar({
        commands,
        workspace,
        editors,
        window: backend.window,
        updates,
        mobile: platform.mobile,
        showHint: platform.mobile ? (text) => notify(text) : null,
    });
    const welcome = new WelcomeView({ settings, commands, openFolder, mobile: platform.mobile });
    main.append(shell.element);
    workbench.append(titlebar.element, main);
    if (!platform.mobile) {
        workbench.append(statusbar.element);
    }
    if (backend.window.available && platform.os === "linux") {
        workbench.append(resizeHandles(backend.window, (error) => reportError("The window could not be resized.", error)));
    }
    root.replaceChildren(workbench);
    if (platform.native && platform.mobile) {
        bindAndroidBackButton(backStack, (error) => reportError("The back button could not be set up.", error));
    }

    // The welcome page takes the editor area's place, so the side bar and panel stay reachable.
    const showWorkspace = (): void => {
        const hasFolder = workspace.root !== null;
        shell.setWelcome(welcome.element, !hasFolder);
        workbench.classList.toggle("has-folder", hasFolder);
    };
    workspace.onDidChangeRoot.on(showWorkspace);
    showWorkspace();

    // Bubble phase: an editor or input that handled the key has already called preventDefault.
    window.addEventListener("keydown", (event) => {
        if (event.defaultPrevented || event.isComposing) {
            return;
        }
        // Ctrl+Shift+C and Ctrl+Shift+V copy and paste in a terminal, so they stay with it.
        if (isTerminalClipboardKey(event)) {
            return;
        }
        const id = commands.commandForKey(event);
        if (id !== null) {
            event.preventDefault();
            commands.execute(id);
        }
    });

    backend.window.onCloseRequested(async () => {
        openFiles.flush();
        return confirmQuit(documents, reportError);
    });

    const openRequest = async (request: OpenRequest): Promise<void> => {
        await openFileWithFolder({ workspace, editors, openFolder }, request.path);
        if (request.needsAccess) {
            notify("Syntext opened a copy of this file. Turn on All files access with Open Folder to edit the original.", "warning");
        } else if (request.copied) {
            notify("Syntext opened a copy of this file, kept in the Opened files folder.", "info");
        }
    };

    return {
        updates,
        openRequestedFile: async () => {
            try {
                const request = await backend.system.takeOpenRequest();
                if (request === null) {
                    return false;
                }
                await openRequest(request);
                return true;
            } catch (error: unknown) {
                reportError("The file could not be opened.", error);
                return false;
            }
        },
        reopenLastFolder: async () => {
            const last = settings.get("recentFolders")[0];
            if (last !== undefined && workspace.root === null && !settings.get("folderClosed")) {
                await openFolder(last, false);
            }
        },
    };
}

async function confirmClose(session: DocumentSession): Promise<"save" | "discard" | "cancel"> {
    return showChoice(
        "Save changes?",
        `${basename(session.path)} has unsaved changes.`,
        [
            { label: "Don't Save", value: "discard", kind: "danger" },
            { label: "Cancel", value: "cancel" },
            { label: "Save", value: "save", kind: "primary" },
        ],
        "cancel",
    );
}

// Asked when the window is closing. Resolves true when it may close.
async function confirmQuit(documents: DocumentManager, reportError: Services["reportError"]): Promise<boolean> {
    const dirty = documents.dirtySessions();
    if (dirty.length === 0) {
        return true;
    }
    const names = dirty.map((session) => basename(session.path)).join(", ");
    const decision = await showChoice(
        "Quit with unsaved changes?",
        `${dirty.length === 1 ? "This file has" : `${dirty.length} files have`} unsaved changes: ${names}.`,
        [
            { label: "Don't Save", value: "discard", kind: "danger" },
            { label: "Cancel", value: "cancel" },
            { label: "Save All", value: "save", kind: "primary" },
        ],
        "cancel",
    );
    if (decision !== "save") {
        return decision === "discard";
    }
    try {
        await documents.saveAll();
        return true;
    } catch (error: unknown) {
        reportError("Some files could not be saved, so Syntext stays open.", error);
        return false;
    }
}

// What extension scripts can see and change: the active editor only.
function extensionHostEditor(editors: EditorArea, notify: Services["notify"]): ExtensionHostEditor {
    const activeView = () => editors.activeGroup?.view ?? null;
    const clamp = (value: number, length: number): number => Math.min(Math.max(value, 0), length);
    return {
        getActive: () => {
            const active = editors.activeEditor;
            if (active === null) {
                return null;
            }
            const state = active.group.view.state;
            const main = state.selection.main;
            return { path: active.session.path, languageId: active.session.languageId, text: state.doc.toString(), selection: { from: main.from, to: main.to } };
        },
        replaceRange: (from, to, text) => {
            const view = activeView();
            if (view === null) {
                throw new Error("No editor is open.");
            }
            const length = view.state.doc.length;
            const start = clamp(Math.min(from, to), length);
            const end = clamp(Math.max(from, to), length);
            view.dispatch({ changes: { from: start, to: end, insert: text }, userEvent: "input.extension" });
        },
        setSelection: (from, to) => {
            const view = activeView();
            if (view === null) {
                throw new Error("No editor is open.");
            }
            const length = view.state.doc.length;
            view.dispatch({ selection: EditorSelection.single(clamp(from, length), clamp(to, length)), scrollIntoView: true });
        },
        showMessage: (extensionId, message, kind) => notify(`${extensionId}: ${message}`, kind),
    };
}

function applyPlatformClasses(platform: PlatformInfo, backend: Backend): void {
    const classes = document.documentElement.classList;
    classes.add(`os-${platform.os}`, platform.mobile ? "is-mobile" : "is-desktop");
    classes.toggle("frameless", backend.window.available);
    classes.toggle("is-browser", !platform.native);
}

function startAutoSave(settings: Settings, documents: DocumentManager, reportError: (message: string, error: unknown) => void): void {
    const autoSaver = new AutoSaver({
        onDidOpen: documents.onDidOpen,
        onDidClose: documents.onDidClose,
        openDocuments: () => documents.all(),
        save: (session, reason) => documents.save(session, reason),
        mode: () => settings.get("autoSave"),
        delayMs: () => settings.get("autoSaveDelay"),
        reportError: (session, error) => reportError(`Could not auto save ${basename(session.path)}.`, error),
    });
    window.addEventListener("blur", () => autoSaver.handleFocusLost());
    // Phones rarely blur the window; leaving the app hides the page instead.
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
            autoSaver.handleFocusLost();
        }
    });
    settings.onDidChange.on((key) => {
        if (key === "autoSave" || key === "autoSaveDelay") {
            autoSaver.handleModeChanged();
        }
    });
}

const EDITOR_PREFERENCE_KEYS: ReadonlySet<string> = new Set([
    "tabSize",
    "insertSpaces",
    "wordWrap",
    "lineNumbers",
    "highlightActiveLine",
    "bracketMatching",
    "autoCloseBrackets",
] satisfies Array<keyof EditorPreferences>);

function editorPreferences(settings: Settings): EditorPreferences {
    return {
        tabSize: settings.get("tabSize"),
        insertSpaces: settings.get("insertSpaces"),
        wordWrap: settings.get("wordWrap"),
        lineNumbers: settings.get("lineNumbers"),
        highlightActiveLine: settings.get("highlightActiveLine"),
        bracketMatching: settings.get("bracketMatching"),
        autoCloseBrackets: settings.get("autoCloseBrackets"),
    };
}

function setEditorFontSize(size: number): void {
    document.documentElement.style.setProperty("--editor-font-size", `${size}px`);
}

function applyEditorFont(settings: Settings): void {
    const style = document.documentElement.style;
    setEditorFontSize(settings.get("fontSize"));
    const family = settings.get("editorFontFamily");
    if (family === "") {
        style.removeProperty("--editor-font-family");
    } else {
        // The built-in fonts stay as fallbacks for a font that is not installed.
        style.setProperty("--editor-font-family", `${family}, var(--font-mono)`);
    }
}

/*
    Runs a change to the editor font, then scrolls every editor so the line that was at its top
    stays there. Without this the scroll position stays in pixels and the view jumps when the
    text gets larger or smaller.
*/
function keepTopLines(editors: EditorArea, changeFont: () => void): void {
    const snapshots = editors.allGroups
        .filter((group) => group.activeSession !== null)
        .map((group) => ({ view: group.view, scroll: group.view.scrollSnapshot() }));
    changeFont();
    for (const { view, scroll } of snapshots) {
        view.dispatch({ effects: scroll });
    }
}

// Every corner radius in the stylesheets is a base size times --roundness, so one setting scales them all.
function applyCornerRoundness(settings: Settings): void {
    document.documentElement.style.setProperty("--roundness", String(settings.get("cornerRoundness") / 100));
}

// Zooming the whole webview keeps dockview's and CodeMirror's mouse positions right, unlike CSS zoom.
function applyWindowZoom(settings: Settings, backend: Backend, reportError: (message: string, error: unknown) => void): void {
    if (!backend.window.available) {
        return;
    }
    backend.window.setZoom(settings.get("uiZoom") / 100).catch((error: unknown) => reportError("Could not change the window zoom.", error));
}
