import { DisposableStore } from "../../core/emitter";
import { rankByFuzzy } from "../../core/fuzzy";
import { basename, dirname, relativePath, validateEntryName } from "../../core/paths";
import type { EditorArea } from "../../editor/editor-area";
import type { ExtensionService } from "../../extensions/extension-service";
import type { DirEntry } from "../../platform/backend";
import type { WorkspaceService } from "../../workspace/workspace-service";
import { h, iconButton } from "../dom";
import type { FileIconProvider } from "../file-icons";
import { highlightText } from "../highlight";
import { icon } from "../icons";
import { showPrompt } from "../modal";

export interface ExplorerDependencies {
    workspace: WorkspaceService;
    editors: EditorArea;
    extensions: ExtensionService;
    icons: FileIconProvider;
    reportError(message: string, error: unknown): void;
}

interface TreeNode {
    entry: DirEntry;
    depth: number;
    expanded: boolean;
    // Null until the folder is first expanded.
    children: TreeNode[] | null;
}

type VisibleRow = { kind: "node"; node: TreeNode } | { kind: "match"; path: string; positions: readonly number[] };

const MAX_FILTER_RESULTS = 300;
const FILTER_DEBOUNCE_MS = 120;

/*
    The folder tree. Folders load lazily when expanded. Typing in the filter box switches to a
    flat, fuzzy-matched list of every file in the workspace.
*/
export class ExplorerView {
    readonly element: HTMLElement;
    private readonly filterInput: HTMLInputElement;
    private readonly tree: HTMLElement;
    private readonly disposables = new DisposableStore();
    private roots: TreeNode[] = [];
    private rows: VisibleRow[] = [];
    private focusedIndex = 0;
    private selectedPath: string | null = null;
    private activePath: string | null = null;
    private filterTimer: ReturnType<typeof setTimeout> | null = null;
    private filterRequest = 0;

    constructor(private readonly deps: ExplorerDependencies) {
        this.filterInput = h("input", { className: "panel-filter-input", attrs: { type: "text", placeholder: "Filter files", spellcheck: "false", "aria-label": "Filter files" } });
        this.tree = h("div", { className: "tree", attrs: { role: "tree", tabindex: "0", "aria-label": "Files" } });
        const toolbar = h(
            "div",
            { className: "panel-toolbar" },
            h("div", { className: "panel-filter" }, icon("search", "icon muted"), this.filterInput),
            iconButton({ icon: icon("filePlus"), label: "New File", onClick: () => void this.createEntry("file") }),
            iconButton({ icon: icon("folderPlus"), label: "New Folder", onClick: () => void this.createEntry("directory") }),
            iconButton({ icon: icon("refresh"), label: "Refresh", onClick: () => void this.refresh() }),
            iconButton({ icon: icon("collapse"), label: "Collapse All", onClick: () => this.collapseAll() }),
        );
        this.element = h("div", { className: "explorer-view" }, toolbar, this.tree);

        this.filterInput.addEventListener("input", () => this.scheduleFilter());
        this.filterInput.addEventListener("keydown", (event) => {
            if (event.key === "ArrowDown") {
                event.preventDefault();
                this.tree.focus();
            } else if (event.key === "Escape" && this.filterInput.value.length > 0) {
                event.stopPropagation();
                this.filterInput.value = "";
                this.render();
            }
        });
        this.tree.addEventListener("keydown", (event) => this.handleTreeKey(event));

        this.disposables.add(deps.workspace.onDidChangeRoot.on(() => void this.loadRoot()));
        this.disposables.add(deps.workspace.onDidChangeFiles.on((folder) => void this.reloadFolder(folder)));
        this.disposables.add(deps.icons.onDidChange.on(() => this.render()));
        this.disposables.add(deps.extensions.onDidChange.on(() => this.render()));
        this.disposables.add(
            deps.editors.onDidChangeActiveEditor.on((active) => {
                this.activePath = active?.session.path ?? null;
                this.render();
            }),
        );
        void this.loadRoot();
    }

    focus(): void {
        this.tree.focus();
    }

    dispose(): void {
        this.disposables.dispose();
    }

    private async loadRoot(): Promise<void> {
        const root = this.deps.workspace.root;
        this.roots = [];
        this.selectedPath = null;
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

    private async toggle(node: TreeNode): Promise<void> {
        if (node.expanded) {
            node.expanded = false;
            this.render();
            return;
        }
        node.children ??= await this.loadChildren(node.entry.path, node.depth + 1);
        node.expanded = true;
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
            const found = this.findNode(node.children ?? [], path);
            if (found !== null) {
                return found;
            }
        }
        return null;
    }

    // Folder new entries go into: the selected folder, the selected file's folder, or the root.
    private targetFolder(): string | null {
        const root = this.deps.workspace.root;
        if (root === null || this.selectedPath === null) {
            return root;
        }
        const node = this.findNode(this.roots, this.selectedPath);
        if (node === null) {
            return root;
        }
        return node.entry.kind === "directory" ? node.entry.path : dirname(node.entry.path);
    }

    private async createEntry(kind: "file" | "directory"): Promise<void> {
        const folder = this.targetFolder();
        if (folder === null) {
            return;
        }
        const name = await showPrompt({
            title: kind === "file" ? "New File" : "New Folder",
            placeholder: kind === "file" ? "name.ext" : "folder name",
            confirmLabel: "Create",
            validate: validateEntryName,
        });
        if (name === null) {
            return;
        }
        try {
            const node = this.findNode(this.roots, folder);
            const path = kind === "file" ? await this.deps.workspace.createFile(folder, name) : await this.deps.workspace.createFolder(folder, name);
            if (node !== null && !node.expanded) {
                await this.toggle(node);
            }
            this.selectedPath = path;
            this.render();
            if (kind === "file") {
                await this.deps.editors.openFile(path);
            }
        } catch (error: unknown) {
            this.deps.reportError(`Could not create ${name}`, error);
        }
    }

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
        const query = this.filterInput.value.trim();
        if (query.length > 0) {
            void this.renderMatches(query);
            return;
        }
        this.filterRequest++;
        const rows: VisibleRow[] = [];
        const visit = (nodes: readonly TreeNode[]): void => {
            for (const node of nodes) {
                rows.push({ kind: "node", node });
                if (node.expanded) {
                    visit(node.children ?? []);
                }
            }
        };
        visit(this.roots);
        this.showRows(rows, this.deps.workspace.root === null ? "No folder open" : "This folder is empty");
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
        this.focusedIndex = Math.min(this.focusedIndex, Math.max(0, rows.length - 1));
        if (rows.length === 0) {
            this.tree.replaceChildren(h("div", { className: "panel-empty", text: emptyText }));
            return;
        }
        this.tree.replaceChildren(...rows.map((row, index) => this.renderRow(row, index)));
    }

    private renderRow(row: VisibleRow, index: number): HTMLElement {
        const element = row.kind === "node" ? this.renderNode(row.node) : this.renderMatch(row.path, row.positions);
        element.classList.toggle("focused", index === this.focusedIndex);
        element.addEventListener("click", () => {
            this.focusedIndex = index;
            void this.activateRow(row);
        });
        return element;
    }

    private renderNode(node: TreeNode): HTMLElement {
        const { entry } = node;
        const isDirectory = entry.kind === "directory";
        const languageId = isDirectory ? "" : this.deps.extensions.languages.detectLanguage(entry.path, "");
        const row = h(
            "div",
            { className: "tree-row", title: entry.path, attrs: { role: "treeitem" } },
            isDirectory ? icon(node.expanded ? "chevronDown" : "chevronRight", "icon twisty") : h("span", { className: "twisty-spacer" }),
            isDirectory ? this.deps.icons.folderIcon(node.expanded) : this.deps.icons.fileIcon(entry.path, languageId),
            h("span", { className: "tree-label", text: entry.name }),
        );
        row.style.setProperty("--depth", String(node.depth));
        row.classList.toggle("selected", entry.path === this.selectedPath);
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

    private async activateRow(row: VisibleRow): Promise<void> {
        if (row.kind === "match") {
            await this.openFile(row.path);
            return;
        }
        this.selectedPath = row.node.entry.path;
        if (row.node.entry.kind === "directory") {
            await this.toggle(row.node);
        } else {
            this.render();
            await this.openFile(row.node.entry.path);
        }
    }

    private async openFile(path: string): Promise<void> {
        try {
            await this.deps.editors.openFile(path);
        } catch (error: unknown) {
            this.deps.reportError(`Could not open ${basename(path)}`, error);
        }
    }

    private handleTreeKey(event: KeyboardEvent): void {
        const row = this.rows[this.focusedIndex];
        switch (event.key) {
            case "ArrowDown":
                this.moveFocus(1);
                break;
            case "ArrowUp":
                this.moveFocus(-1);
                break;
            case "Enter":
                if (row !== undefined) {
                    void this.activateRow(row);
                }
                break;
            case "ArrowRight":
                if (row?.kind === "node" && row.node.entry.kind === "directory" && !row.node.expanded) {
                    void this.toggle(row.node);
                }
                break;
            case "ArrowLeft":
                if (row?.kind === "node" && row.node.expanded) {
                    void this.toggle(row.node);
                }
                break;
            default:
                return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    private moveFocus(delta: number): void {
        if (this.rows.length === 0) {
            return;
        }
        this.focusedIndex = Math.min(this.rows.length - 1, Math.max(0, this.focusedIndex + delta));
        const children = this.tree.children;
        for (let index = 0; index < children.length; index++) {
            children[index]?.classList.toggle("focused", index === this.focusedIndex);
        }
        children[this.focusedIndex]?.scrollIntoView({ block: "nearest" });
    }
}
