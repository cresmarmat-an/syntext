import { ChangeSet } from "@codemirror/state";
import { DisposableStore } from "../../core/emitter";
import { basename, dirname, relativePath } from "../../core/paths";
import { compileSearch, findInText, replaceInText, type LineMatch, type SearchOptions } from "../../core/text-search";
import type { EditorArea } from "../../editor/editor-area";
import { openLocation } from "../../editor/navigation";
import type { ExtensionService } from "../../extensions/extension-service";
import type { FileMatches, WorkspaceBackend } from "../../platform/backend";
import type { DocumentManager } from "../../workspace/document-manager";
import type { DocumentSession } from "../../workspace/document-session";
import type { WorkspaceService } from "../../workspace/workspace-service";
import { h, iconButton } from "../dom";
import type { FileIconProvider } from "../file-icons";
import { icon, type IconName } from "../icons";
import { showChoice } from "../modal";

export interface SearchDependencies {
    workspace: WorkspaceService;
    files: WorkspaceBackend;
    documents: DocumentManager;
    editors: EditorArea;
    extensions: ExtensionService;
    icons: FileIconProvider;
    reportError(message: string, error: unknown): void;
    notify(message: string): void;
}

const SEARCH_DEBOUNCE_MS = 300;
const MAX_MATCHES = 5_000;
// Characters of context kept before a match in the result preview.
const PREVIEW_LEADING_CHARS = 36;

type ToggleKey = "matchCase" | "wholeWord" | "isRegex";

/*
    Find and replace across the workspace. Files open in an editor are searched in their
    current, possibly unsaved, text; the rest are searched on disk by the backend.
*/
export class SearchView {
    readonly title = "Search";
    readonly actions: readonly HTMLElement[] = [];
    readonly element: HTMLElement;
    private readonly queryInput: HTMLInputElement;
    private readonly replaceInput: HTMLInputElement;
    private readonly replaceRow: HTMLElement;
    private readonly summary: HTMLElement;
    private readonly results: HTMLElement;
    private readonly collapsed = new Set<string>();
    private readonly disposables = new DisposableStore();
    private options: SearchOptions = { query: "", isRegex: false, matchCase: false, wholeWord: false };
    private lastResults: FileMatches[] = [];
    private searchTimer: ReturnType<typeof setTimeout> | null = null;
    private searchRequest = 0;

    constructor(private readonly deps: SearchDependencies) {
        this.queryInput = h("input", { className: "search-input", attrs: { type: "text", placeholder: "Search", spellcheck: "false", "aria-label": "Search" } });
        this.replaceInput = h("input", { className: "search-input", attrs: { type: "text", placeholder: "Replace", spellcheck: "false", "aria-label": "Replace" } });
        const replaceToggle = iconButton({ icon: icon("chevronRight"), label: "Toggle Replace", className: "replace-toggle", onClick: () => this.toggleReplace(replaceToggle) });
        const queryField = h(
            "div",
            { className: "search-field" },
            this.queryInput,
            this.createToggle("matchCase", "caseSensitive", "Match Case"),
            this.createToggle("wholeWord", "wholeWord", "Match Whole Word"),
            this.createToggle("isRegex", "regex", "Use Regular Expression"),
        );
        this.replaceRow = h(
            "div",
            { className: "search-field-row replace-row", attrs: { hidden: "" } },
            h("div", { className: "search-field" }, this.replaceInput),
            iconButton({ icon: icon("replace"), label: "Replace All", onClick: () => void this.replaceAll() }),
        );
        this.summary = h("div", { className: "search-summary" });
        this.results = h("div", { className: "search-results", attrs: { role: "tree" } });
        this.element = h(
            "div",
            { className: "search-view" },
            h("div", { className: "search-form" }, h("div", { className: "search-field-row" }, replaceToggle, queryField), this.replaceRow),
            this.summary,
            this.results,
        );

        this.queryInput.addEventListener("input", () => this.scheduleSearch());
        this.queryInput.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                this.runSearchNow();
            }
        });
        this.disposables.add(deps.workspace.onDidChangeRoot.on(() => this.clearResults()));
        this.disposables.add(deps.documents.onDidSave.on(() => this.scheduleSearch()));
        this.renderResults(false);
    }

    focus(): void {
        this.queryInput.focus();
        this.queryInput.select();
    }

    // Starts a search for the given text, for example the editor selection.
    searchFor(text: string): void {
        this.queryInput.value = text;
        this.runSearchNow();
        this.focus();
    }

    dispose(): void {
        this.disposables.dispose();
    }

    private createToggle(key: ToggleKey, iconName: IconName, label: string): HTMLButtonElement {
        const button = iconButton({
            icon: icon(iconName),
            label,
            className: "search-toggle",
            onClick: () => {
                this.options = { ...this.options, [key]: !this.options[key] };
                button.classList.toggle("active", this.options[key]);
                button.setAttribute("aria-pressed", String(this.options[key]));
                this.runSearchNow();
            },
        });
        button.setAttribute("aria-pressed", "false");
        return button;
    }

    private toggleReplace(button: HTMLButtonElement): void {
        const show = this.replaceRow.hidden;
        this.replaceRow.hidden = !show;
        button.replaceChildren(icon(show ? "chevronDown" : "chevronRight"));
        if (show) {
            this.replaceInput.focus();
        }
    }

    private scheduleSearch(): void {
        if (this.searchTimer !== null) {
            clearTimeout(this.searchTimer);
        }
        this.searchTimer = setTimeout(() => this.runSearchNow(), SEARCH_DEBOUNCE_MS);
    }

    private runSearchNow(): void {
        if (this.searchTimer !== null) {
            clearTimeout(this.searchTimer);
            this.searchTimer = null;
        }
        void this.search();
    }

    private clearResults(): void {
        this.searchRequest++;
        this.lastResults = [];
        this.renderResults(false);
    }

    private async search(): Promise<void> {
        const options: SearchOptions = { ...this.options, query: this.queryInput.value };
        const request = ++this.searchRequest;
        if (options.query.length === 0 || this.deps.workspace.root === null) {
            this.clearResults();
            return;
        }
        const compiled = compileSearch(options);
        if (!compiled.ok) {
            this.lastResults = [];
            this.summary.textContent = compiled.error;
            this.summary.classList.add("error");
            this.results.replaceChildren();
            return;
        }
        this.summary.classList.remove("error");
        this.summary.textContent = "Searching...";
        try {
            const fromDisk = await this.deps.files.search(options, MAX_MATCHES);
            if (request !== this.searchRequest) {
                return;
            }
            this.lastResults = mergeOpenDocuments(fromDisk.files, this.deps.documents.all(), compiled.pattern);
            this.renderResults(fromDisk.truncated);
        } catch (error: unknown) {
            if (request === this.searchRequest) {
                this.summary.textContent = "Search failed.";
                this.deps.reportError("Search failed", error);
            }
        }
    }

    private renderResults(truncated: boolean): void {
        const matchCount = this.lastResults.reduce((total, file) => total + file.matches.length, 0);
        if (this.queryInput.value.length === 0) {
            this.summary.textContent = this.deps.workspace.root === null ? "Open a folder to search it." : "Type to search the workspace.";
        } else if (matchCount === 0) {
            this.summary.textContent = "No results.";
        } else {
            const files = this.lastResults.length;
            this.summary.textContent = `${matchCount} result${matchCount === 1 ? "" : "s"} in ${files} file${files === 1 ? "" : "s"}${truncated ? " (limit reached)" : ""}`;
        }
        this.results.replaceChildren(...this.lastResults.map((file) => this.renderFile(file)));
    }

    private renderFile(file: FileMatches): HTMLElement {
        const root = this.deps.workspace.root ?? "";
        const relative = relativePath(root, file.path);
        const isCollapsed = this.collapsed.has(file.path);
        const header = h(
            "div",
            { className: "search-file", title: file.path, attrs: { role: "treeitem", "aria-expanded": String(!isCollapsed) } },
            icon(isCollapsed ? "chevronRight" : "chevronDown", "icon twisty"),
            this.deps.icons.fileIcon(file.path, this.deps.extensions.languages.detectLanguage(file.path, "")),
            h("span", { className: "search-file-name", text: basename(relative) }),
            h("span", { className: "search-file-folder", text: dirname(relative) }),
            h("span", { className: "count-badge", text: String(file.matches.length) }),
        );
        header.addEventListener("click", () => {
            if (isCollapsed) {
                this.collapsed.delete(file.path);
            } else {
                this.collapsed.add(file.path);
            }
            this.renderResults(false);
        });
        const group = h("div", { className: "search-file-group" }, header);
        if (!isCollapsed) {
            group.append(...file.matches.map((match) => this.renderMatch(file.path, match)));
        }
        return group;
    }

    private renderMatch(path: string, match: LineMatch): HTMLElement {
        const previewStart = Math.max(0, match.start - PREVIEW_LEADING_CHARS);
        const leading = (previewStart > 0 ? "..." : "") + match.lineText.slice(previewStart, match.start).trimStart();
        const row = h(
            "div",
            { className: "search-match", attrs: { role: "treeitem" } },
            h("span", { className: "search-match-line", text: String(match.line) }),
            h("span", { className: "search-match-text" }, leading, h("mark", { text: match.lineText.slice(match.start, match.end) }), match.lineText.slice(match.end)),
        );
        row.addEventListener("click", () => {
            void openLocation(this.deps.editors, this.deps.documents, { path, line: match.line, column: match.start, length: match.end - match.start }).catch((error: unknown) =>
                this.deps.reportError(`Could not open ${basename(path)}`, error),
            );
        });
        return row;
    }

    private async replaceAll(): Promise<void> {
        const options: SearchOptions = { ...this.options, query: this.queryInput.value };
        const replacement = this.replaceInput.value;
        const matchCount = this.lastResults.reduce((total, file) => total + file.matches.length, 0);
        if (matchCount === 0) {
            return;
        }
        const fileCount = this.lastResults.length;
        const confirmed = await showChoice(
            "Replace All",
            `Replace ${matchCount} match${matchCount === 1 ? "" : "es"} in ${fileCount} file${fileCount === 1 ? "" : "s"} with "${replacement}"? Files that are not open are saved right away.`,
            [
                { label: "Cancel", value: false },
                { label: "Replace", value: true, kind: "primary" },
            ],
            false,
        );
        if (!confirmed) {
            return;
        }
        let replaced = 0;
        let changedFiles = 0;
        for (const file of this.lastResults) {
            try {
                const count = await this.replaceInFile(file.path, options, replacement);
                replaced += count;
                changedFiles += count > 0 ? 1 : 0;
            } catch (error: unknown) {
                this.deps.reportError(`Could not replace in ${basename(file.path)}`, error);
            }
        }
        this.deps.notify(`Replaced ${replaced} match${replaced === 1 ? "" : "es"} in ${changedFiles} file${changedFiles === 1 ? "" : "s"}.`);
        this.runSearchNow();
    }

    private async replaceInFile(path: string, options: SearchOptions, replacement: string): Promise<number> {
        const session = this.deps.documents.get(path);
        if (session !== undefined) {
            const current = session.doc.toString();
            const result = replaceInText(current, options, replacement);
            if ("error" in result) {
                throw new Error(result.error);
            }
            if (result.count > 0) {
                session.applyChanges(minimalChange(current, result.text));
            }
            return result.count;
        }
        const text = await this.deps.files.readFile(path);
        const result = replaceInText(text, options, replacement);
        if ("error" in result) {
            throw new Error(result.error);
        }
        if (result.count > 0) {
            await this.deps.files.writeFile(path, result.text);
        }
        return result.count;
    }
}

// Replaces disk results for open files with matches in their current editor text.
function mergeOpenDocuments(fromDisk: readonly FileMatches[], openSessions: readonly DocumentSession[], pattern: RegExp): FileMatches[] {
    const byPath = new Map(fromDisk.map((file) => [file.path, file]));
    for (const session of openSessions) {
        const matches = findInText(session.doc.toString(), pattern);
        if (matches.length > 0) {
            byPath.set(session.path, { path: session.path, matches });
        } else {
            byPath.delete(session.path);
        }
    }
    return [...byPath.values()].sort((left, right) => left.path.localeCompare(right.path));
}

// One change covering only the span between the common prefix and suffix, so cursors elsewhere stay put.
function minimalChange(before: string, after: string): ChangeSet {
    let prefix = 0;
    const shorter = Math.min(before.length, after.length);
    while (prefix < shorter && before.charCodeAt(prefix) === after.charCodeAt(prefix)) {
        prefix++;
    }
    let suffix = 0;
    while (suffix < shorter - prefix && before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)) {
        suffix++;
    }
    return ChangeSet.of({ from: prefix, to: before.length - suffix, insert: after.slice(prefix, after.length - suffix) }, before.length);
}
