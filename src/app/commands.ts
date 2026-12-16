import { redo, undo } from "@codemirror/commands";
import { openSearchPanel } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import { DisposableStore } from "../core/emitter";
import { basename, dirname, isSameOrInside, joinPath, validateEntryName } from "../core/paths";
import type { EditorArea } from "../editor/editor-area";
import { findDefinition, type DefinitionSources } from "../editor/definition-finder";
import { openLocation } from "../editor/navigation";
import {
    formatJsonDocument,
    joinSelectedLines,
    removeDuplicateLines,
    rewriteLines,
    rewriteSelections,
    sortLines,
    toTitleCase,
    trimTrailingWhitespace,
} from "../editor/text-transforms";
import type { ExtensionService } from "../extensions/extension-service";
import type { ExtensionHost } from "../extensions/host/extension-host";
import type { Shell } from "../shell/shell";
import type { SearchView } from "../ui/panels/search-view";
import { showChoice, showPrompt } from "../ui/modal";
import type { SettingsView } from "../ui/settings/settings-view";
import type { ZoomStep } from "../viewers/viewer";
import type { DocumentManager } from "../workspace/document-manager";
import type { WorkspaceService } from "../workspace/workspace-service";
import type { CommandDefinition, CommandRegistry } from "./command-registry";
import type { QuickOpen } from "./quick-open";
import { clampFontSize } from "./editor-zoom";
import type { Settings } from "./settings";

export interface CommandContext {
    commands: CommandRegistry;
    settings: Settings;
    settingsView: SettingsView;
    workspace: WorkspaceService;
    documents: DocumentManager;
    editors: EditorArea;
    extensions: ExtensionService;
    quickOpen: QuickOpen;
    shell: Shell;
    search: SearchView;
    definitions: DefinitionSources;
    openFolder(path: string): Promise<void>;
    // Closes the open files (asking about unsaved ones) and the folder.
    closeFolder(): Promise<void>;
    notify(message: string, kind: "info" | "warning" | "error"): void;
}

/*
    Commands the palette shows and keys trigger. Shortcuts follow the ones common across desktop
    code editors where one exists, so muscle memory carries over; "mod" is Ctrl, or Cmd on macOS.
*/
export function registerBuiltinCommands(context: CommandContext): void {
    const { commands, editors, shell, quickOpen } = context;
    const definitions: CommandDefinition[] = [
        { id: "workbench.quickOpen", title: "Go to File", category: "Go", keybinding: "mod+p", run: () => quickOpen.show() },
        { id: "workbench.commandPalette", title: "Show All Commands", category: "View", keybinding: "mod+shift+p", run: () => quickOpen.show(">") },
        { id: "workbench.commandPaletteAlternate", title: "Show All Commands", category: "View", keybinding: "f1", hidden: true, run: () => quickOpen.show(">") },
        { id: "navigate.goToLine", title: "Go to Line", category: "Go", keybinding: "mod+g", run: () => quickOpen.show(":") },
        { id: "navigate.goToSymbol", title: "Go to Symbol in File", category: "Go", keybinding: "mod+shift+o", run: () => quickOpen.show("@") },
        { id: "navigate.goToDefinition", title: "Go to Definition", category: "Go", keybinding: "f12", run: () => goToDefinition(context) },
        { id: "navigate.back", title: "Go Back", category: "Go", keybinding: "alt+left", run: () => editors.goBack() },
        { id: "navigate.forward", title: "Go Forward", category: "Go", keybinding: "alt+right", run: () => editors.goForward() },
        { id: "file.save", title: "Save", category: "File", keybinding: "mod+s", run: () => editors.saveActive() },
        { id: "file.saveAll", title: "Save All", category: "File", keybinding: "mod+alt+s", run: () => context.documents.saveAll() },
        { id: "file.newFile", title: "New File", category: "File", keybinding: "mod+n", run: () => newFile(context) },
        { id: "file.openFolder", title: "Open Folder", category: "File", keybinding: "mod+o", run: () => pickAndOpenFolder(context) },
        { id: "file.openRecentFolder", title: "Open Recent Folder", category: "File", run: () => quickOpen.pickRecentFolder() },
        { id: "file.closeFolder", title: "Close Folder", category: "File", isEnabled: () => context.workspace.root !== null, run: () => context.closeFolder() },
        { id: "file.openDefaultFolder", title: "Open Syntext Folder", category: "File", run: () => openDefaultFolder(context) },
        { id: "editor.close", title: "Close Editor", category: "View", keybinding: "mod+w", run: () => editors.closeActiveEditor() },
        { id: "editor.reopenClosed", title: "Reopen Closed Editor", category: "View", keybinding: "mod+shift+t", run: () => reopenClosedEditor(context) },
        { id: "editor.closeAll", title: "Close All Editors", category: "View", run: () => editors.closeAllEditors() },
        { id: "editor.closeOthers", title: "Close Other Editors", category: "View", run: () => editors.closeOtherEditors() },
        { id: "editor.closeSaved", title: "Close Saved Editors", category: "View", run: () => editors.closeSavedEditors() },
        // The editor handles its own undo and find keys; these are for the app menu and the palette.
        { id: "edit.undo", title: "Undo", category: "Edit", run: () => runOnEditor(context, undo) },
        { id: "edit.redo", title: "Redo", category: "Edit", run: () => runOnEditor(context, redo) },
        { id: "edit.find", title: "Find and Replace in File", category: "Edit", run: () => runOnEditor(context, openSearchPanel) },
        { id: "edit.sortLinesAscending", title: "Sort Lines Ascending", category: "Edit", run: () => runOnEditor(context, (view) => rewriteLines(view, (lines) => sortLines(lines))) },
        { id: "edit.sortLinesDescending", title: "Sort Lines Descending", category: "Edit", run: () => runOnEditor(context, (view) => rewriteLines(view, (lines) => sortLines(lines, true))) },
        { id: "edit.deleteDuplicateLines", title: "Delete Duplicate Lines", category: "Edit", run: () => runOnEditor(context, (view) => rewriteLines(view, removeDuplicateLines)) },
        { id: "edit.trimTrailingWhitespace", title: "Trim Trailing Whitespace", category: "Edit", run: () => runOnEditor(context, (view) => rewriteLines(view, trimTrailingWhitespace)) },
        { id: "edit.joinLines", title: "Join Lines", category: "Edit", keybinding: "mod+shift+j", run: () => runOnEditor(context, joinSelectedLines) },
        { id: "edit.upperCase", title: "Transform to Uppercase", category: "Edit", run: () => runOnEditor(context, (view) => rewriteSelections(view, (text) => text.toUpperCase())) },
        { id: "edit.lowerCase", title: "Transform to Lowercase", category: "Edit", run: () => runOnEditor(context, (view) => rewriteSelections(view, (text) => text.toLowerCase())) },
        { id: "edit.titleCase", title: "Transform to Title Case", category: "Edit", run: () => runOnEditor(context, (view) => rewriteSelections(view, toTitleCase)) },
        { id: "edit.formatJson", title: "Format JSON", category: "Edit", keybinding: "shift+alt+f", run: () => formatJson(context) },
        { id: "editor.next", title: "Show Next Editor", category: "View", keybinding: "ctrl+tab", run: () => editors.showRelativeEditor(1) },
        { id: "editor.previous", title: "Show Previous Editor", category: "View", keybinding: "ctrl+shift+tab", run: () => editors.showRelativeEditor(-1) },
        { id: "editor.nextAlternate", title: "Show Next Editor", category: "View", keybinding: "mod+pagedown", hidden: true, run: () => editors.showRelativeEditor(1) },
        { id: "editor.previousAlternate", title: "Show Previous Editor", category: "View", keybinding: "mod+pageup", hidden: true, run: () => editors.showRelativeEditor(-1) },
        { id: "view.showExplorer", title: "Show Explorer", category: "View", keybinding: "mod+shift+e", run: () => shell.showSideView("explorer", true) },
        { id: "view.showSearch", title: "Search in Files", category: "View", keybinding: "mod+shift+f", run: () => showSearch(context) },
        { id: "view.showOutline", title: "Show Outline", category: "View", run: () => shell.showSideView("outline", true) },
        // The id predates the side bar; it stays so shortcuts people changed keep working.
        { id: "view.toggleFiles", title: "Toggle Side Bar", category: "View", keybinding: "mod+b", run: () => shell.toggleSideBar() },
        { id: "view.toggleExtensions", title: "Show Extensions", category: "View", keybinding: "mod+shift+x", run: () => shell.toggleSideView("extensions") },
        { id: "view.showOutput", title: "Show Output", category: "View", keybinding: "mod+shift+u", run: () => shell.showPanelView("output", true) },
        { id: "view.togglePreview", title: "Toggle Preview", category: "View", keybinding: "mod+shift+v", run: () => togglePreview(context) },
        { id: "editor.toggleWordWrap", title: "Toggle Word Wrap", category: "View", keybinding: "alt+z", run: () => context.settings.set("wordWrap", !context.settings.get("wordWrap")) },
        { id: "view.zoomIn", title: "Increase Editor Font Size", category: "View", keybinding: "mod+=", run: () => zoom(context, 1) },
        // Ctrl++ for keyboards where plus needs Shift, and for the number pad's plus key.
        { id: "view.zoomInAlternate", title: "Increase Editor Font Size", category: "View", keybinding: "mod+plus", hidden: true, run: () => zoom(context, 1) },
        { id: "view.zoomOut", title: "Decrease Editor Font Size", category: "View", keybinding: "mod+-", run: () => zoom(context, -1) },
        { id: "view.resetZoom", title: "Reset Editor Font Size", category: "View", keybinding: "mod+0", run: () => zoom(context, 0) },
        { id: "preferences.openSettings", title: "Open Settings", category: "Preferences", keybinding: "mod+,", run: () => context.settingsView.open() },
        { id: "preferences.indentation", title: "Change Indentation", category: "Preferences", hidden: true, run: () => context.settingsView.open("indent") },
        { id: "preferences.colorTheme", title: "Color Theme", category: "Preferences", run: () => quickOpen.pickColorTheme() },
        { id: "preferences.iconTheme", title: "File Icon Theme", category: "Preferences", run: () => quickOpen.pickIconTheme() },
        { id: "editor.changeLanguage", title: "Change Language Mode", category: "Editor", run: () => quickOpen.pickLanguage() },
        { id: "view.resetLayout", title: "Reset Layout", category: "View", run: () => shell.resetLayout() },
    ];
    if (context.settingsView.hasKeyboardSection) {
        definitions.push({ id: "preferences.keyboardShortcuts", title: "Keyboard Shortcuts", category: "Preferences", run: () => context.settingsView.openSection("Keyboard") });
    }
    if (context.workspace.canPickFiles) {
        definitions.push({ id: "file.openFile", title: "Open File", category: "File", run: () => pickAndOpenFile(context) });
    }
    if (shell.panelViews.includes("terminal")) {
        definitions.push({ id: "view.toggleTerminal", title: "Toggle Terminal", category: "View", keybinding: "ctrl+`", run: () => shell.togglePanelView("terminal") });
    }
    if (shell.canSplitEditor) {
        definitions.push({ id: "view.togglePanel", title: "Toggle Panel", category: "View", keybinding: "mod+j", run: () => shell.togglePanel() });
    }
    if (shell.canSplitEditor) {
        definitions.push(
            { id: "editor.split", title: "Split Editor Right", category: "View", keybinding: "mod+\\", run: () => editors.splitActive("right") },
            { id: "editor.splitDown", title: "Split Editor Down", category: "View", run: () => editors.splitActive("below") },
        );
    }
    for (const definition of definitions) {
        commands.register(definition);
    }
}

/*
    Commands contributed by installed extensions run in their sandboxed worker. They are
    registered again whenever the set of enabled extensions changes.
*/
export function registerExtensionCommands(commands: CommandRegistry, extensions: ExtensionService, host: ExtensionHost, notify: CommandContext["notify"]): DisposableStore {
    const store = new DisposableStore();
    const names = new Map(extensions.summaries().map((summary) => [summary.manifest.id, summary.manifest.displayName]));
    const keys = new Map(extensions.keybindings().map((binding) => [binding.command, binding.key]));
    for (const command of extensions.commands()) {
        const definition: CommandDefinition = {
            id: command.command,
            title: command.title,
            category: names.get(command.extensionId) ?? command.extensionId,
            run: () => host.runCommand(command.extensionId, command.command),
        };
        const key = keys.get(command.command);
        if (commands.has(command.command)) {
            notify(`${command.extensionId} declares the command "${command.command}", which is already taken.`, "warning");
            continue;
        }
        try {
            store.add(commands.register(key === undefined ? definition : { ...definition, keybinding: key }));
        } catch (error: unknown) {
            // A malformed key in the manifest should not cost the extension its command.
            notify(`${command.extensionId}: ${error instanceof Error ? error.message : String(error)}`, "warning");
            store.add(commands.register(definition));
        }
    }
    return store;
}

async function goToDefinition(context: CommandContext): Promise<void> {
    const active = context.editors.activeEditor;
    if (active === null) {
        return;
    }
    const state = active.group.view.state;
    const word = state.wordAt(state.selection.main.head);
    if (word === null) {
        return;
    }
    const name = state.sliceDoc(word.from, word.to);
    const location = await findDefinition(name, active.session, context.definitions);
    if (location === null) {
        context.notify(`No definition found for "${name}".`, "info");
        return;
    }
    await openLocation(context.editors, context.documents, { ...location, length: name.length });
}

async function newFile(context: CommandContext): Promise<void> {
    const root = context.workspace.root;
    if (root === null) {
        context.notify("Open a folder before creating files.", "info");
        return;
    }
    const name = await showPrompt({ title: "New File", placeholder: "File name, e.g. main.rs", confirmLabel: "Create", validate: validateEntryName });
    if (name === null) {
        return;
    }
    const path = await context.workspace.createFile(root, name);
    await context.editors.openFile(path);
}

async function pickAndOpenFolder(context: CommandContext): Promise<void> {
    if (!(await ensureStorageAccess(context))) {
        return;
    }
    const path = await context.workspace.pickFolder();
    if (path !== null) {
        await context.openFolder(path);
    }
}

/*
    Android lets Syntext read folders outside its own storage only after the user turns on
    All files access, so Syntext explains why before Android shows its settings page.
*/
export async function ensureStorageAccess(context: Pick<CommandContext, "workspace" | "notify">): Promise<boolean> {
    const storage = context.workspace.storage;
    if (!storage.required || (await storage.granted())) {
        return true;
    }
    const proceed = await showChoice(
        "Allow access to your files?",
        "To open and save folders in your phone's storage, Syntext needs the All files access permission. Android shows its settings next: turn on access for Syntext, then come back.",
        [
            { label: "Not Now", value: false },
            { label: "Continue", value: true, kind: "primary" },
        ],
        false,
    );
    if (!proceed) {
        return false;
    }
    if (await storage.request()) {
        return true;
    }
    context.notify("Syntext can only open its own Syntext folder until All files access is turned on.", "warning");
    return false;
}

async function pickAndOpenFile(context: CommandContext): Promise<void> {
    const path = await context.workspace.pickFile();
    if (path !== null) {
        await openFileWithFolder(context, path);
    }
}

/*
    A file inside the open folder opens as a tab. Any other file opens with its own folder,
    since file access is limited to the open folder.
*/
export async function openFileWithFolder(context: Pick<CommandContext, "workspace" | "editors" | "openFolder">, path: string): Promise<void> {
    const root = context.workspace.root;
    if (root !== null && isSameOrInside(root, path)) {
        await context.editors.openFile(path);
        return;
    }
    await context.openFolder(dirname(path));
    // The opened root is the folder's resolved path, which can differ from the picked one (links).
    const opened = context.workspace.root;
    if (opened !== null && opened !== root) {
        await context.editors.openFile(joinPath(opened, basename(path)));
    }
}

async function openDefaultFolder(context: CommandContext): Promise<void> {
    const path = await context.workspace.defaultFolder();
    if (path === null) {
        context.notify("This device has no default Syntext folder.", "warning");
        return;
    }
    await context.openFolder(path);
}

// Opens the search view and, when text is selected on one line, searches for it.
function showSearch(context: CommandContext): void {
    const view = context.editors.activeEditor?.group.view;
    const selection = view?.state.selection.main;
    const selected = view === undefined || selection === undefined || selection.empty ? "" : view.state.sliceDoc(selection.from, selection.to);
    context.shell.showSideView("search", true);
    if (selected.length > 0 && !selected.includes("\n")) {
        context.search.searchFor(selected);
    }
}

// Runs an editor command on the file in front, then gives the editor the keyboard back.
function runOnEditor(context: CommandContext, command: (view: EditorView) => boolean): void {
    const view = context.editors.activeEditor?.group.view;
    if (view === undefined) {
        return;
    }
    command(view);
    view.focus();
}

async function reopenClosedEditor(context: CommandContext): Promise<void> {
    if (!(await context.editors.reopenClosedEditor())) {
        context.notify("There is no closed file to reopen.", "info");
    }
}

// Lays out the active JSON file. Says why when the file is not JSON or has a mistake.
function formatJson(context: CommandContext): void {
    const active = context.editors.activeEditor;
    if (active === null) {
        return;
    }
    const { languageId } = active.session;
    if (languageId !== "json" && languageId !== "jsonc") {
        context.notify("Format JSON works on JSON files.", "info");
        return;
    }
    if (!formatJsonDocument(active.group.view)) {
        context.notify(languageId === "jsonc" ? "This file could not be formatted. Comments and trailing commas are kept only by hand." : "This file could not be formatted because it is not valid JSON. The preview shows where the mistake is.", "warning");
    }
    active.group.view.focus();
}

// Opens or closes the rendered preview of the active file, saying so when its kind has none.
function togglePreview(context: CommandContext): void {
    const group = context.editors.activeGroup;
    if (group === null || group.activePath === null) {
        context.notify("Open a Markdown, HTML, SVG, CSV, TSV or JSON file to see its preview.", "info");
        return;
    }
    if (group.togglePreview() === "unsupported") {
        context.notify("There is no preview for this kind of file. Previews show Markdown, HTML, SVG, CSV, TSV and JSON.", "info");
    }
}

// Zooms the picture or document in the active viewer tab, otherwise changes the editor font size.
function zoom(context: CommandContext, step: ZoomStep): void {
    if (context.editors.zoomActiveViewer(step)) {
        return;
    }
    if (step === 0) {
        context.settings.reset("fontSize");
    } else {
        context.settings.set("fontSize", clampFontSize(context.settings.get("fontSize") + step));
    }
}
