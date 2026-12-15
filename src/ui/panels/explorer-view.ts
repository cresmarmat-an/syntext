import { DisposableStore, toDisposable } from "../../core/emitter";
import { rankByFuzzy } from "../../core/fuzzy";
import { basename, dirname, isSameOrInside, rebasePath, relativePath, validateEntryName } from "../../core/paths";
import type { EditorArea } from "../../editor/editor-area";
import type { ExtensionService } from "../../extensions/extension-service";
import type { DirEntry } from "../../platform/backend";
import type { WorkspaceService } from "../../workspace/workspace-service";
import { showContextMenu, type MenuItem } from "../context-menu";
import { h, iconButton } from "../dom";
import { currentAppDrag, endAppDrag, startAppDrag } from "../drag-state";
import type { FileIconProvider } from "../file-icons";
import { highlightText } from "../highlight";
import { icon } from "../icons";
import { ExplorerActions, type TransferMode } from "./explorer-actions";
import { TreeSelection } from "./tree-selection";

export interface ExplorerDependencies {
    workspace: WorkspaceService;
    editors: EditorArea;
    extensions: ExtensionService;
    icons: FileIconProvider;
    reportError(message: string, error: unknown): void;
    notify(message: string): void;
    // Runs Open Folder from the empty explorer.
    requestOpenFolder(): void;
}

interface TreeNode {
    entry: DirEntry;
    depth: number;
    expanded: boolean;
    // Null until the folder is first expanded.
    children: TreeNode[] | null;
}

type EntryKind = DirEntry["kind"];

type VisibleRow =
    | { kind: "node"; node: TreeNode }
    | { kind: "match"; path: string; positions: readonly number[] }
    // The inline name box for a new file or folder.
    | { kind: "create"; folder: string; entryKind: EntryKind; depth: number };

type Editing = { kind: "rename"; path: string } | { kind: "create"; folder: string; entryKind: EntryKind };

const MAX_FILTER_RESULTS = 300;
const FILTER_DEBOUNCE_MS = 120;
// Hovering a dragged item over a closed folder opens it after this long.
const DRAG_EXPAND_DELAY_MS = 600;
// Holding a finger on a row this long opens its menu, as a right-click does.
const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP_PX = 10;
// A long-press can also raise a contextmenu event; one menu per press is enough.
const MENU_DEDUPE_MS = 800;
const WATCH_DEBOUNCE_MS = 150;

/*
    The folder tree. Folders load lazily when expanded and are watched while expanded, so
    outside changes appear on their own. Rows support multi-select, inline rename and
    creation, a context menu (right-click or long-press), drag and drop, and cut, copy and
    paste. Typing in the filter box switches to a flat, fuzzy-matched list of every file.
*/
export class ExplorerView {
    readonly title = "Explorer";
    readonly element: HTMLElement;
    // New File, New Folder, Refresh and Collapse All, shown in the section header.
    readonly actions: readonly HTMLElement[];
    private readonly filterInput: HTMLInputElement;
    private readonly tree: HTMLElement;
    private readonly disposables = new DisposableStore();
    private readonly fileActions: ExplorerActions;
    private readonly selection = new TreeSelection();
    private roots: TreeNode[] = [];
    private rows: VisibleRow[] = [];
    private focusedIndex = 0;
    // The path of the focused row, so focus stays on an entry when rows shift or it is renamed.
    private focusedPath: string | null = null;
    private activePath: string | null = null;
    private editing: Editing | null = null;
    private dropFolder: string | null = null;
    private expandTimer: ReturnType<typeof setTimeout> | null = null;
    private filterTimer: ReturnType<typeof setTimeout> | null = null;
    private filterRequest = 0;
    private watchTimer: ReturnType<typeof setTimeout> | null = null;
    private watchedKey = "";
    private lastMenuAt = 0;
    private suppressClick = false;

    constructor(private readonly deps: ExplorerDependencies) {
        this.fileActions = new ExplorerActions(deps);
        this.filterInput = h("input", { className: "panel-filter-input", attrs: { type: "text", placeholder: "Filter files", spellcheck: "false", "aria-label": "Filter files" } });
        this.tree = h("div", { className: "tree", attrs: { role: "tree", tabindex: "0", "aria-label": "Files", "aria-multiselectable": "true" } });
        this.actions = [
            iconButton({ icon: icon("filePlus"), label: "New File", onClick: () => this.beginCreate("file") }),
            iconButton({ icon: icon("folderPlus"), label: "New Folder", onClick: () => this.beginCreate("directory") }),
            iconButton({ icon: icon("refresh"), label: "Refresh", onClick: () => void this.refresh() }),
            iconButton({ icon: icon("collapse"), label: "Collapse All", onClick: () => this.collapseAll() }),
        ];
        const toolbar = h("div", { className: "panel-toolbar" }, h("div", { className: "panel-filter" }, icon("search", "icon muted"), this.filterInput));
        this.element = h("div", { className: "explorer-view" }, toolbar, this.tree);

        this.filterInput.addEventListener("input", () => this.scheduleFilter());
        this.filterInput.addEventListener("keydown", (event) => this.handleFilterKey(event));
        this.tree.addEventListener("keydown", (event) => this.handleTreeKey(event));
        this.tree.addEventListener("contextmenu", (event) => this.handleBackgroundMenu(event));
        this.tree.addEventListener("dragover", (event) => this.handleDragOver(event));
        this.tree.addEventListener("drop", (event) => void this.handleDrop(event));
        this.tree.addEventListener("dragleave", (event) => {
            if (event.relatedTarget === null || !this.tree.contains(event.relatedTarget as Node)) {
                this.setDropFolder(null);
            }
        });
        const clearDrop = (): void => this.setDropFolder(null);
        window.addEventListener("dragend", clearDrop);
        this.disposables.add(toDisposable(() => window.removeEventListener("dragend", clearDrop)));

        this.disposables.add(deps.workspace.onDidChangeRoot.on(() => void this.loadRoot()));
        this.disposables.add(deps.workspace.onDidChangeFiles.on((folder) => void this.reloadFolder(folder)));
        this.disposables.add(deps.workspace.onDidChangeHiddenEntries.on(() => void this.refresh()));
        this.disposables.add(
            deps.workspace.onDidMoveEntry.on(({ from, to }) => {
                this.selection.remap((path) => rebasePath(path, from, to));
                this.focusedPath = this.focusedPath === null ? null : rebasePath(this.focusedPath, from, to);
            }),
        );
        this.disposables.add(deps.icons.onDidChange.on(() => this.render()));
        this.disposables.add(deps.extensions.onDidChange.on(() => this.render()));
        this.disposables.add(
            deps.editors.onDidChangeActiveEditor.on((active) => {
                this.activePath = active?.session.path ?? null;
                this.render();
            }),
        );
        this.disposables.add(toDisposable(() => this.clearTimers()));
        void this.loadRoot();
    }

    focus(): void {
        this.tree.focus();
    }

    dispose(): void {
        this.disposables.dispose();
    }

    // Loading and refreshing

    private async loadRoot(): Promise<void> {
        const root = this.deps.workspace.root;
        this.roots = [];
        this.selection.clear();
        this.fileActions.clearClipboard();
        this.editing = null;
        if (root !== null) {
            this.roots = await this.loadChildren(root, 0);
        }
        this.render();
    }

    private async loadChildren(folder: string, depth: number): Promise<TreeNode[]> {
        try {
            const entries = await this.deps.workspace.readDir(folder);
            return entries.map((entry) => ({ entry, depth, expanded: false, children: null }));
        } catch (error: unknown) {
            this.deps.reportError(`Could not read ${basename(folder)}`, error);
            return [];
        }
    }

    private async setExpanded(node: TreeNode, expanded: boolean): Promise<void> {
        if (node.entry.kind !== "directory" || node.expanded === expanded) {
            return;
        }
        if (expanded) {
            node.children ??= await this.loadChildren(node.entry.path, node.depth + 1);
        }
        node.expanded = expanded;
        this.render();
    }

    private async reloadFolder(folder: string): Promise<void> {
        const root = this.deps.workspace.root;
        if (root === null) {
            return;
        }
        if (folder === root) {
            this.roots = await this.mergeChildren(this.roots, root, 0);
        } else {
            const node = this.findNode(this.roots, folder);
            if (node === null || node.children === null) {
                return;
            }
            node.children = await this.mergeChildren(node.children, folder, node.depth + 1);
        }
        if (this.filterInput.value.trim().length === 0) {
            this.selection.retain((path) => !isSameOrInside(folder, path) || this.findNode(this.roots, path) !== null);
        }
        this.render();
    }

    // Reloads a folder while keeping the expansion state of entries that still exist.
    private async mergeChildren(previous: TreeNode[], folder: string, depth: number): Promise<TreeNode[]> {
        const byPath = new Map(previous.map((node) => [node.entry.path, node]));
        const fresh = await this.loadChildren(folder, depth);
        return fresh.map((node) => byPath.get(node.entry.path) ?? node);
    }

    private async refresh(): Promise<void> {
        const root = this.deps.workspace.root;
        if (root === null) {
            return;
        }
        const reloadExpanded = async (nodes: TreeNode[]): Promise<void> => {
            for (const node of nodes) {
                if (node.expanded && node.children !== null) {
                    node.children = await this.mergeChildren(node.children, node.entry.path, node.depth + 1);
                    await reloadExpanded(node.children);
                }
            }
        };
        this.roots = await this.mergeChildren(this.roots, root, 0);
        await reloadExpanded(this.roots);
        this.render();
    }

    private collapseAll(): void {
        const collapse = (nodes: TreeNode[]): void => {
            for (const node of nodes) {
                node.expanded = false;
                collapse(node.children ?? []);
            }
        };
        collapse(this.roots);
        this.render();
    }

    private findNode(nodes: readonly TreeNode[], path: string): TreeNode | null {
        for (const node of nodes) {
            if (node.entry.path === path) {
                return node;
            }
            if (isSameOrInside(node.entry.path, path)) {
                return this.findNode(node.children ?? [], path);
            }
        }
        return null;
    }

    // Watches the root and every expanded folder, so outside changes show up without Refresh.
    private scheduleWatch(): void {
        const root = this.deps.workspace.root;
        const folders: string[] = root === null ? [] : [root];
        const visit = (nodes: readonly TreeNode[]): void => {
            for (const node of nodes) {
                if (node.expanded) {
                    folders.push(node.entry.path);
                    visit(node.children ?? []);
                }
            }
        };
        visit(this.roots);
        const key = folders.join("\n");
        if (key === this.watchedKey) {
            return;
        }
        this.watchedKey = key;
        if (this.watchTimer !== null) {
            clearTimeout(this.watchTimer);
        }
        this.watchTimer = setTimeout(() => {
            this.watchTimer = null;
            this.deps.workspace.watch(folders).catch((error: unknown) => {
                // Watching is a convenience and Refresh still works, so this is logged, not shown.
                console.error("Syntext could not watch the open folders for changes.", error);
            });
        }, WATCH_DEBOUNCE_MS);
    }

    // Rendering

    private scheduleFilter(): void {
        if (this.filterTimer !== null) {
            clearTimeout(this.filterTimer);
        }
        this.filterTimer = setTimeout(() => {
            this.filterTimer = null;
            this.render();
        }, FILTER_DEBOUNCE_MS);
    }

    private render(): void {
        this.scheduleWatch();
        const query = this.filterInput.value.trim();
        if (query.length > 0) {
            void this.renderMatches(query);
            return;
        }
        this.filterRequest++;
        const rows: VisibleRow[] = [];
        const creating = this.editing?.kind === "create" ? this.editing : null;
        const root = this.deps.workspace.root;
        if (creating !== null && creating.folder === root) {
            rows.push({ kind: "create", folder: creating.folder, entryKind: creating.entryKind, depth: 0 });
        }
        const visit = (nodes: readonly TreeNode[]): void => {
            for (const node of nodes) {
                rows.push({ kind: "node", node });
                if (creating !== null && creating.folder === node.entry.path) {
                    rows.push({ kind: "create", folder: creating.folder, entryKind: creating.entryKind, depth: node.depth + 1 });
                }
                if (node.expanded) {
                    visit(node.children ?? []);
                }
            }
        };
        visit(this.roots);
        this.showRows(rows, root === null ? "You have not opened a folder yet." : "This folder is empty");
    }

    private async renderMatches(query: string): Promise<void> {
        const request = ++this.filterRequest;
        const root = this.deps.workspace.root ?? "";
        let files: string[];
        try {
            files = await this.deps.workspace.files();
        } catch (error: unknown) {
            this.deps.reportError("Could not list files", error);
            return;
        }
        if (request !== this.filterRequest) {
            return;
        }
        const ranked = rankByFuzzy(query, files, (path) => relativePath(root, path), MAX_FILTER_RESULTS);
        this.showRows(
            ranked.map(({ item, match }) => ({ kind: "match", path: item, positions: match.positions })),
            "No matching files",
        );
    }

    private showRows(rows: VisibleRow[], emptyText: string): void {
        this.rows = rows;
        const followed = this.focusedPath === null ? -1 : rows.findIndex((row) => this.rowPath(row) === this.focusedPath);
        this.focusedIndex = followed >= 0 ? followed : Math.min(this.focusedIndex, Math.max(0, rows.length - 1));
        this.focusedPath = this.rowPath(rows[this.focusedIndex]);
        this.element.classList.toggle("no-folder", this.deps.workspace.root === null);
        if (rows.length === 0) {
            this.tree.replaceChildren(this.emptyState(emptyText));
            return;
        }
        this.tree.replaceChildren(...rows.map((row, index) => this.renderRow(row, index)));
        this.tree.querySelector<HTMLInputElement>(".tree-rename-input")?.focus();
    }

    private emptyState(text: string): HTMLElement {
        const empty = h("div", { className: "panel-empty", text });
        if (this.deps.workspace.root === null) {
            const open = h("button", { className: "primary-button", text: "Open Folder", attrs: { type: "button" } });
            open.addEventListener("click", () => this.deps.requestOpenFolder());
            empty.append(open);
        }
        return empty;
    }

    private renderRow(row: VisibleRow, index: number): HTMLElement {
        if (row.kind === "create") {
            return this.renderCreateRow(row.folder, row.entryKind, row.depth);
        }
        const path = row.kind === "node" ? row.node.entry.path : row.path;
        const element = row.kind === "node" ? this.renderNode(row.node) : this.renderMatch(row.path, row.positions);
        element.dataset.path = path;
        element.dataset.index = String(index);
        element.classList.toggle("focused", index === this.focusedIndex);
        element.classList.toggle("selected", this.selection.has(path));
        element.classList.toggle("cut", this.fileActions.isCut(path));
        element.classList.toggle("drop-target", row.kind === "node" && path === this.dropFolder);
        element.setAttribute("aria-selected", String(this.selection.has(path)));
        if (this.editing?.kind === "rename" && this.editing.path === path) {
            return element;
        }
        element.draggable = true;
        element.addEventListener("click", (event) => this.handleRowClick(index, event));
        element.addEventListener("dblclick", () => this.focusOpenedFile(index));
        element.addEventListener("contextmenu", (event) => this.handleRowMenu(index, event));
        element.addEventListener("pointerdown", (event) => this.handleLongPress(index, event));
        element.addEventListener("dragstart", (event) => this.handleDragStart(path, event));
        return element;
    }

    private renderNode(node: TreeNode): HTMLElement {
        const { entry } = node;
        const isDirectory = entry.kind === "directory";
        const languageId = isDirectory ? "" : this.deps.extensions.languages.detectLanguage(entry.path, "");
        const renaming = this.editing?.kind === "rename" && this.editing.path === entry.path;
        const row = h(
            "div",
            { className: "tree-row", title: entry.path, attrs: { role: "treeitem" } },
            isDirectory ? icon(node.expanded ? "chevronDown" : "chevronRight", "icon twisty") : h("span", { className: "twisty-spacer" }),
            isDirectory ? this.deps.icons.folderIcon(node.expanded) : this.deps.icons.fileIcon(entry.path, languageId),
            renaming ? this.nameInput(entry.name, entry.kind, (name) => void this.commitRename(entry.path, name)) : h("span", { className: "tree-label", text: entry.name }),
        );
        row.style.setProperty("--depth", String(node.depth));
        row.classList.toggle("active-file", entry.path === this.activePath);
        if (isDirectory) {
            row.setAttribute("aria-expanded", String(node.expanded));
        }
        return row;
    }

    private renderMatch(path: string, positions: readonly number[]): HTMLElement {
        const root = this.deps.workspace.root ?? "";
        const relative = relativePath(root, path);
        const nameStart = relative.length - basename(relative).length;
        const nameMarks = positions.filter((position) => position >= nameStart).map((position) => position - nameStart);
        const languageId = this.deps.extensions.languages.detectLanguage(path, "");
        const row = h(
            "div",
            { className: "tree-row match-row", title: path, attrs: { role: "treeitem" } },
            this.deps.icons.fileIcon(path, languageId),
            h("span", { className: "tree-label" }, ...highlightText(basename(relative), nameMarks)),
            h("span", { className: "tree-detail", text: dirname(relative) }),
        );
        row.classList.toggle("active-file", path === this.activePath);
        return row;
    }

    private renderCreateRow(folder: string, kind: EntryKind, depth: number): HTMLElement {
        const row = h(
            "div",
            { className: "tree-row editing", attrs: { role: "treeitem" } },
            h("span", { className: "twisty-spacer" }),
            kind === "directory" ? this.deps.icons.folderIcon(false) : icon("file", "icon"),
            this.nameInput("", kind, (name) => void this.commitCreate(folder, kind, name)),
        );
        row.style.setProperty("--depth", String(depth));
        return row;
    }

    /*
        The inline name box for rename and create. Enter or leaving the box commits, Escape
        cancels. An invalid name keeps the box open with the reason as its tooltip.
    */
    private nameInput(initial: string, kind: EntryKind, commit: (name: string) => void): HTMLInputElement {
        const input = h("input", { className: "tree-rename-input", attrs: { type: "text", spellcheck: "false", autocomplete: "off", "aria-label": "Name" } });
        input.value = initial;
        let settled = false;
        const finish = (accept: boolean): void => {
            if (settled) {
                return;
            }
            const value = input.value.trim();
            const committing = accept && value.length > 0 && value !== initial;
            if (committing) {
                const problem = validateEntryName(value);
                if (problem !== null) {
                    input.classList.add("invalid");
                    input.title = problem;
                    return;
                }
            }
            settled = true;
            if (committing) {
                commit(value);
            } else {
                this.cancelEditing();
            }
        };
        input.addEventListener("keydown", (event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
                event.preventDefault();
                finish(true);
            } else if (event.key === "Escape") {
                event.preventDefault();
                finish(false);
            }
        });
        input.addEventListener("input", () => {
            input.classList.remove("invalid");
            input.title = "";
        });
        // Leaving the box with an invalid name drops the edit instead of trapping focus.
        input.addEventListener("blur", () => {
            finish(true);
            if (!settled) {
                settled = true;
                this.cancelEditing();
            }
        });
        input.addEventListener("click", (event) => event.stopPropagation());
        input.addEventListener("pointerdown", (event) => event.stopPropagation());
        // Select the name without its extension, so typing replaces just the name.
        requestAnimationFrame(() => {
            const dot = initial.lastIndexOf(".");
            input.setSelectionRange(0, kind === "file" && dot > 0 ? dot : initial.length);
        });
        return input;
    }

    // Selection and activation

    private visiblePaths(): string[] {
        return this.rows.flatMap((row) => (row.kind === "node" ? [row.node.entry.path] : row.kind === "match" ? [row.path] : []));
    }

    private rowPath(row: VisibleRow | undefined): string | null {
        if (row === undefined || row.kind === "create") {
            return null;
        }
        return row.kind === "node" ? row.node.entry.path : row.path;
    }

    private handleRowClick(index: number, event: MouseEvent): void {
        if (this.suppressClick) {
            this.suppressClick = false;
            return;
        }
        const row = this.rows[index];
        const path = this.rowPath(row);
        if (row === undefined || path === null) {
            return;
        }
        this.focusRow(index);
        if (event.ctrlKey || event.metaKey) {
            this.selection.toggle(path);
            this.render();
            return;
        }
        if (event.shiftKey) {
            this.selection.extendTo(path, this.visiblePaths());
            this.render();
            return;
        }
        this.selection.selectOnly(path);
        void this.activateRow(row, false);
    }

    // A double click moves focus from the tree into the file that the first click opened.
    private focusOpenedFile(index: number): void {
        const row = this.rows[index];
        if (row !== undefined && (row.kind === "match" || (row.kind === "node" && row.node.entry.kind === "file"))) {
            void this.activateRow(row, true);
        }
    }

    /*
        Opens a file row or toggles a folder row. A single click keeps focus in the tree so
        that keys such as F2 and Delete still act on the selection; Enter moves to the editor.
    */
    private async activateRow(row: VisibleRow, focusEditor: boolean): Promise<void> {
        if (row.kind === "match") {
            this.render();
            await this.openFile(row.path, focusEditor);
        } else if (row.kind === "node" && row.node.entry.kind === "directory") {
            await this.setExpanded(row.node, !row.node.expanded);
        } else if (row.kind === "node") {
            this.render();
            await this.openFile(row.node.entry.path, focusEditor);
        }
    }

    private async openFile(path: string, focusEditor: boolean): Promise<void> {
        try {
            await this.deps.editors.openFile(path, { focus: focusEditor });
        } catch (error: unknown) {
            this.deps.reportError(`Could not open ${basename(path)}`, error);
        }
    }

    // The selected entries, or the focused row when nothing is selected.
    private targets(): string[] {
        if (this.selection.size > 0) {
            return this.selection.paths;
        }
        const focused = this.rowPath(this.rows[this.focusedIndex]);
        return focused === null ? [] : [focused];
    }

    // Folder that new entries and pastes go into: the chosen folder, a file's folder, or the root.
    private targetFolder(): string | null {
        const root = this.deps.workspace.root;
        const path = this.selection.size === 1 ? (this.selection.paths[0] ?? null) : this.selection.size === 0 ? null : this.rowPath(this.rows[this.focusedIndex]);
        if (root === null || path === null) {
            return root;
        }
        return this.isDirectory(path) ? path : dirname(path);
    }

    private isDirectory(path: string): boolean {
        return this.findNode(this.roots, path)?.entry.kind === "directory";
    }

    // Create, rename, delete, clipboard

    private beginCreate(kind: EntryKind, folder: string | null = this.targetFolder()): void {
        if (folder === null) {
            return;
        }
        this.filterInput.value = "";
        const node = this.findNode(this.roots, folder);
        this.editing = { kind: "create", folder, entryKind: kind };
        if (node !== null && !node.expanded) {
            void this.setExpanded(node, true);
        } else {
            this.render();
        }
    }

    private async commitCreate(folder: string, kind: EntryKind, name: string): Promise<void> {
        this.editing = null;
        try {
            const path = kind === "file" ? await this.deps.workspace.createFile(folder, name) : await this.deps.workspace.createFolder(folder, name);
            this.selection.selectOnly(path);
            this.render();
            if (kind === "file") {
                // A new file is opened ready to type into.
                await this.deps.editors.openFile(path);
                return;
            }
        } catch (error: unknown) {
            this.deps.reportError(`Could not create ${name}`, error);
            this.render();
        }
        this.tree.focus();
    }

    private beginRename(path: string | null = this.targets()[0] ?? null): void {
        if (path === null || this.filterInput.value.trim().length > 0) {
            return;
        }
        this.selection.selectOnly(path);
        this.editing = { kind: "rename", path };
        this.render();
    }

    private async commitRename(path: string, name: string): Promise<void> {
        this.editing = null;
        const renamed = await this.fileActions.rename(path, name);
        if (renamed !== null) {
            this.selection.selectOnly(renamed);
        }
        this.render();
        this.tree.focus();
    }

    private cancelEditing(): void {
        this.editing = null;
        this.render();
        this.tree.focus();
    }

    private async deleteSelection(permanent: boolean): Promise<void> {
        const deleted = await this.fileActions.delete(this.targets(), permanent);
        this.selection.retain((path) => !deleted.some((gone) => isSameOrInside(gone, path)));
        this.render();
        this.tree.focus();
    }

    private async paste(): Promise<void> {
        const folder = this.targetFolder();
        if (folder === null) {
            return;
        }
        await this.selectAfter(this.fileActions.paste(folder));
    }

    private async selectAfter(operation: Promise<string[]>): Promise<void> {
        const paths = await operation;
        if (paths.length > 0) {
            this.selection.selectAll(paths);
        }
        this.render();
    }

    private setClipboard(mode: TransferMode): void {
        this.fileActions.setClipboard(mode, this.targets());
        this.render();
    }

    // Context menu

    private menuItems(paths: readonly string[]): MenuItem[] {
        const single = paths.length === 1 ? (paths[0] ?? null) : null;
        const folder = this.targetFolder();
        const items: MenuItem[] = [
            { label: "New File", icon: "filePlus", run: () => this.beginCreate("file", folder) },
            { label: "New Folder", icon: "folderPlus", run: () => this.beginCreate("directory", folder) },
            "separator",
        ];
        if (paths.length > 0) {
            items.push(
                { label: "Cut", shortcut: "Ctrl+X", run: () => this.setClipboard("move") },
                { label: "Copy", shortcut: "Ctrl+C", run: () => this.setClipboard("copy") },
            );
        }
        items.push({ label: "Paste", shortcut: "Ctrl+V", disabled: !this.fileActions.hasClipboard, run: () => void this.paste() });
        if (paths.length === 0) {
            items.push("separator", { label: "Refresh", icon: "refresh", run: () => void this.refresh() }, { label: "Collapse All", icon: "collapse", run: () => this.collapseAll() });
            return items;
        }
        items.push(
            "separator",
            { label: "Copy Path", shortcut: "Shift+Alt+C", run: () => void this.fileActions.copyPaths(paths, false) },
            { label: "Copy Relative Path", run: () => void this.fileActions.copyPaths(paths, true) },
        );
        if (single !== null && this.deps.workspace.canReveal) {
            items.push({ label: "Show in File Manager", icon: "folderOpen", run: () => void this.fileActions.reveal(single) });
        }
        items.push(
            "separator",
            { label: "Rename", shortcut: "F2", disabled: single === null, run: () => this.beginRename(single) },
            { label: this.deps.workspace.usesTrash ? "Move to Trash" : "Delete", icon: "trash", shortcut: "Del", danger: true, run: () => void this.deleteSelection(false) },
        );
        return items;
    }

    private openMenu(x: number, y: number): void {
        this.lastMenuAt = Date.now();
        showContextMenu(this.menuItems(this.selection.paths), x, y, () => this.tree.focus());
    }

    private handleRowMenu(index: number, event: MouseEvent): void {
        event.preventDefault();
        event.stopPropagation();
        if (Date.now() - this.lastMenuAt < MENU_DEDUPE_MS) {
            return;
        }
        const path = this.rowPath(this.rows[index]);
        if (path === null) {
            return;
        }
        this.focusRow(index);
        if (!this.selection.has(path)) {
            this.selection.selectOnly(path);
        }
        this.render();
        this.openMenu(event.clientX, event.clientY);
    }

    private handleBackgroundMenu(event: MouseEvent): void {
        event.preventDefault();
        if (this.deps.workspace.root === null || Date.now() - this.lastMenuAt < MENU_DEDUPE_MS) {
            return;
        }
        this.selection.clear();
        this.render();
        this.openMenu(event.clientX, event.clientY);
    }

    // Touch screens: holding a row opens its menu, since there is no right button.
    private handleLongPress(index: number, event: PointerEvent): void {
        if (event.pointerType !== "touch") {
            return;
        }
        const target = event.currentTarget as HTMLElement;
        const startX = event.clientX;
        const startY = event.clientY;
        const cancel = (): void => {
            clearTimeout(timer);
            target.removeEventListener("pointermove", onMove);
            target.removeEventListener("pointerup", cancel);
            target.removeEventListener("pointercancel", cancel);
        };
        const onMove = (move: PointerEvent): void => {
            if (Math.hypot(move.clientX - startX, move.clientY - startY) > LONG_PRESS_SLOP_PX) {
                cancel();
            }
        };
        const timer = setTimeout(() => {
            cancel();
            if (Date.now() - this.lastMenuAt < MENU_DEDUPE_MS) {
                return;
            }
            const path = this.rowPath(this.rows[index]);
            if (path === null) {
                return;
            }
            this.focusRow(index);
            this.selection.selectOnly(path);
            this.suppressClick = true;
            this.render();
            this.openMenu(startX, startY);
        }, LONG_PRESS_MS);
        target.addEventListener("pointermove", onMove);
        target.addEventListener("pointerup", cancel);
        target.addEventListener("pointercancel", cancel);
    }

    // Drag and drop: drop on a folder to move into it, hold Ctrl or Alt to copy instead.

    // The folder a drop lands in: the folder under the pointer, a file's folder, or the root.
    private dropFolderAt(event: DragEvent): string | null {
        const element = event.target instanceof Element ? event.target.closest<HTMLElement>(".tree-row[data-index]") : null;
        const row = element === null ? undefined : this.rows[Number(element.dataset.index)];
        if (row === undefined) {
            return this.filterInput.value.trim().length > 0 ? null : this.deps.workspace.root;
        }
        if (row.kind === "node") {
            return row.node.entry.kind === "directory" ? row.node.entry.path : dirname(row.node.entry.path);
        }
        return row.kind === "match" ? dirname(row.path) : row.folder;
    }

    private handleDragStart(path: string, event: DragEvent): void {
        if (!this.selection.has(path)) {
            /*
                The row classes change in place: rebuilding the tree here would remove the row
                that the drag starts from, and WebKit then cancels the drag.
            */
            this.selection.selectOnly(path);
            this.syncSelectionClasses();
        }
        const paths = this.selection.paths;
        const files = paths.filter((candidate) => !this.isDirectory(candidate));
        startAppDrag({ kind: "files", paths, files }, event.dataTransfer);
    }

    private syncSelectionClasses(): void {
        for (const row of this.tree.querySelectorAll<HTMLElement>(".tree-row[data-path]")) {
            const selected = this.selection.has(row.dataset.path ?? "");
            row.classList.toggle("selected", selected);
            row.setAttribute("aria-selected", String(selected));
        }
    }

    private dropMode(event: DragEvent): TransferMode {
        return event.ctrlKey || event.altKey || event.metaKey ? "copy" : "move";
    }

    private handleDragOver(event: DragEvent): void {
        const drag = currentAppDrag(event);
        const folder = this.dropFolderAt(event);
        if (drag?.kind !== "files" || folder === null) {
            return;
        }
        event.preventDefault();
        const mode = this.dropMode(event);
        const blocked = drag.paths.some((path) => isSameOrInside(path, folder) || (mode === "move" && dirname(path) === folder));
        if (blocked) {
            if (event.dataTransfer !== null) {
                event.dataTransfer.dropEffect = "none";
            }
            this.setDropFolder(null);
            return;
        }
        if (event.dataTransfer !== null) {
            event.dataTransfer.dropEffect = mode;
        }
        this.setDropFolder(folder);
    }

    private async handleDrop(event: DragEvent): Promise<void> {
        const drag = currentAppDrag(event);
        const folder = this.dropFolder;
        this.setDropFolder(null);
        if (drag?.kind !== "files" || folder === null) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        endAppDrag();
        await this.selectAfter(this.fileActions.transfer(drag.paths, folder, this.dropMode(event)));
    }

    private setDropFolder(folder: string | null): void {
        if (folder === this.dropFolder) {
            return;
        }
        this.dropFolder = folder;
        if (this.expandTimer !== null) {
            clearTimeout(this.expandTimer);
            this.expandTimer = null;
        }
        const node = folder === null ? null : this.findNode(this.roots, folder);
        if (node !== null && !node.expanded) {
            this.expandTimer = setTimeout(() => void this.setExpanded(node, true), DRAG_EXPAND_DELAY_MS);
        }
        this.tree.classList.toggle("drop-target", folder !== null && folder === this.deps.workspace.root);
        for (const row of this.tree.querySelectorAll<HTMLElement>(".tree-row")) {
            row.classList.toggle("drop-target", folder !== null && row.dataset.path === folder);
        }
    }

    // Keyboard

    private handleFilterKey(event: KeyboardEvent): void {
        if (event.key === "ArrowDown") {
            event.preventDefault();
            this.tree.focus();
        } else if (event.key === "Escape" && this.filterInput.value.length > 0) {
            event.stopPropagation();
            this.filterInput.value = "";
            this.render();
        }
    }

    private handleTreeKey(event: KeyboardEvent): void {
        if (event.target !== this.tree || !this.runTreeKey(event)) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    // Returns false for keys the tree does not use, so they reach the global shortcuts.
    private runTreeKey(event: KeyboardEvent): boolean {
        const mod = event.ctrlKey || event.metaKey;
        const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
        if (mod && !event.shiftKey && !event.altKey) {
            return this.runModifiedKey(key);
        }
        if (event.shiftKey && event.altKey && key === "c") {
            void this.fileActions.copyPaths(this.targets(), mod);
            return true;
        }
        if (mod || event.altKey) {
            return false;
        }
        return this.runPlainKey(key, event.shiftKey);
    }

    private runModifiedKey(key: string): boolean {
        switch (key) {
            case "c":
                this.setClipboard("copy");
                return true;
            case "x":
                this.setClipboard("move");
                return true;
            case "v":
                void this.paste();
                return true;
            case "a":
                this.selection.selectAll(this.visiblePaths());
                this.render();
                return true;
            default:
                return false;
        }
    }

    private runPlainKey(key: string, shift: boolean): boolean {
        const row = this.rows[this.focusedIndex];
        switch (key) {
            case "ArrowDown":
            case "ArrowUp":
                this.moveFocus(this.focusedIndex + (key === "ArrowDown" ? 1 : -1), shift);
                return true;
            case "Home":
            case "End":
                this.moveFocus(key === "Home" ? 0 : this.rows.length - 1, shift);
                return true;
            case "ArrowRight":
                this.expandOrEnter(row);
                return true;
            case "ArrowLeft":
                this.collapseOrLeave(row);
                return true;
            case "Enter":
                if (row !== undefined) {
                    void this.activateRow(row, true);
                }
                return true;
            case "F2":
                this.beginRename();
                return true;
            case "Delete":
                void this.deleteSelection(shift);
                return true;
            case "Escape":
                this.fileActions.clearClipboard();
                this.selection.clear();
                this.render();
                return true;
            case "ContextMenu":
                this.openMenuAtFocus();
                return true;
            case "F10":
                if (shift) {
                    this.openMenuAtFocus();
                }
                return shift;
            default:
                return false;
        }
    }

    private focusRow(index: number): void {
        this.focusedIndex = index;
        this.focusedPath = this.rowPath(this.rows[index]);
    }

    private moveFocus(index: number, extend: boolean): void {
        if (this.rows.length === 0) {
            return;
        }
        this.focusRow(Math.min(this.rows.length - 1, Math.max(0, index)));
        const path = this.rowPath(this.rows[this.focusedIndex]);
        if (path !== null) {
            if (extend) {
                this.selection.extendTo(path, this.visiblePaths());
            } else {
                this.selection.selectOnly(path);
            }
        }
        this.render();
        this.tree.children[this.focusedIndex]?.scrollIntoView({ block: "nearest" });
    }

    private expandOrEnter(row: VisibleRow | undefined): void {
        if (row?.kind !== "node" || row.node.entry.kind !== "directory") {
            return;
        }
        if (!row.node.expanded) {
            void this.setExpanded(row.node, true);
        } else if ((row.node.children ?? []).length > 0) {
            this.moveFocus(this.focusedIndex + 1, false);
        }
    }

    private collapseOrLeave(row: VisibleRow | undefined): void {
        if (row?.kind !== "node") {
            return;
        }
        if (row.node.expanded) {
            void this.setExpanded(row.node, false);
            return;
        }
        const parent = dirname(row.node.entry.path);
        const parentIndex = this.rows.findIndex((candidate) => candidate.kind === "node" && candidate.node.entry.path === parent);
        if (parentIndex >= 0) {
            this.moveFocus(parentIndex, false);
        }
    }

    private openMenuAtFocus(): void {
        if (this.selection.size === 0) {
            const path = this.rowPath(this.rows[this.focusedIndex]);
            if (path !== null) {
                this.selection.selectOnly(path);
                this.render();
            }
        }
        const element = this.tree.children[this.focusedIndex];
        const bounds = (element ?? this.tree).getBoundingClientRect();
        this.openMenu(bounds.left + 24, bounds.bottom);
    }

    private clearTimers(): void {
        for (const timer of [this.filterTimer, this.expandTimer, this.watchTimer]) {
            if (timer !== null) {
                clearTimeout(timer);
            }
        }
    }
}
