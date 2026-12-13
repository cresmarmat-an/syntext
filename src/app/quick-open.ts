import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { fuzzyMatch, rankByFuzzy } from "../core/fuzzy";
import { basename, dirname, relativePath } from "../core/paths";
import type { EditorArea } from "../editor/editor-area";
import { openLocation } from "../editor/navigation";
import type { SymbolService } from "../editor/symbol-service";
import type { ExtensionService } from "../extensions/extension-service";
import type { FileIconProvider } from "../ui/file-icons";
import { icon } from "../ui/icons";
import { SYMBOL_ICONS } from "../ui/panels/outline-view";
import type { QuickInput, QuickItem, QuickResult } from "../ui/quick-input";
import type { DocumentManager } from "../workspace/document-manager";
import type { WorkspaceService } from "../workspace/workspace-service";
import type { CommandRegistry } from "./command-registry";
import type { ThemeService } from "./theme-service";

export interface QuickOpenDependencies {
    input: QuickInput;
    commands: CommandRegistry;
    workspace: WorkspaceService;
    editors: EditorArea;
    documents: DocumentManager;
    symbols: SymbolService;
    extensions: ExtensionService;
    themes: ThemeService;
    icons: FileIconProvider;
    recentFolders(): readonly string[];
    openFolder(path: string): Promise<void>;
}

// Typing one of these first switches Quick Open to another mode, as in the command palette.
const COMMAND_PREFIX = ">";
const LINE_PREFIX = ":";
const SYMBOL_PREFIX = "@";
const MAX_FILE_RESULTS = 100;
const LINE_COLUMN_PATTERN = /^\s*(\d+)\s*(?:[:,]\s*(\d+))?\s*$/;

/*
    Every list-and-filter overlay: files, commands, Go to Line, Go to Symbol and the theme and
    language pickers. One QuickInput instance shows whichever provider is active.
*/
export class QuickOpen {
    constructor(private readonly deps: QuickOpenDependencies) {}

    show(prefix = ""): void {
        this.deps.input.show({ value: prefix, placeholder: "Search files by name (> commands, : line, @ symbol)", provider: (value) => this.provide(value) });
    }

    pickColorTheme(): void {
        const current = this.deps.themes.colorThemeId;
        const themes = this.deps.extensions.themes();
        this.pick("Select color theme", themes.map(({ contribution }) => ({
            label: contribution.label,
            description: contribution.id === current ? "current" : contribution.uiTheme,
            run: () => this.deps.themes.selectColorTheme(contribution.id),
        })));
    }

    pickIconTheme(): void {
        const current = this.deps.themes.iconThemeId;
        const none: QuickItem = { label: "None", description: current === null ? "current" : "built-in glyphs", run: () => this.deps.themes.selectIconTheme(null) };
        const themes = this.deps.extensions.iconThemes().map(({ contribution }): QuickItem => ({
            label: contribution.label,
            ...(contribution.id === current ? { description: "current" } : {}),
            run: () => this.deps.themes.selectIconTheme(contribution.id),
        }));
        this.pick("Select file icon theme", [none, ...themes]);
    }

    // Recent folders other than the open one, most recent first.
    pickRecentFolder(): void {
        const current = this.deps.workspace.root;
        const folders = this.deps.recentFolders().filter((folder) => folder !== current);
        this.pick(
            folders.length === 0 ? "No other recent folders" : "Select a folder to open",
            folders.map((folder) => ({ label: basename(folder), description: dirname(folder), icon: icon("folder"), run: () => this.deps.openFolder(folder) })),
        );
    }

    pickLanguage(): void {
        const session = this.deps.editors.activeEditor?.session;
        if (session === undefined) {
            return;
        }
        const languages = [...this.deps.extensions.languages.allLanguages()].sort((a, b) => a.displayName.localeCompare(b.displayName));
        this.pick(
            "Select language mode",
            languages.map((language) => ({
                label: language.displayName,
                description: language.id === session.languageId ? `${language.id} (current)` : language.id,
                run: () => session.setLanguage(language.id),
            })),
        );
    }

    // A fuzzy-filtered list with fixed items, used by the pickers.
    private pick(placeholder: string, items: QuickItem[]): void {
        this.deps.input.show({
            value: "",
            placeholder,
            provider: (value) => {
                const ranked = rankByFuzzy(value, items, (item) => item.label, items.length);
                return { items: ranked.map(({ item, match }) => ({ ...item, highlights: match.positions })), emptyMessage: "No matches" };
            },
        });
    }

    private provide(value: string): QuickResult | Promise<QuickResult> {
        if (value.startsWith(COMMAND_PREFIX)) {
            return this.commandItems(value.slice(COMMAND_PREFIX.length).trim());
        }
        if (value.startsWith(LINE_PREFIX)) {
            return this.lineItems(value.slice(LINE_PREFIX.length));
        }
        if (value.startsWith(SYMBOL_PREFIX)) {
            return this.symbolItems(value.slice(SYMBOL_PREFIX.length).trim());
        }
        return this.fileItems(value.trim());
    }

    private async fileItems(query: string): Promise<QuickResult> {
        const root = this.deps.workspace.root;
        if (root === null) {
            return { items: [], emptyMessage: "Open a folder to search its files" };
        }
        const files = await this.deps.workspace.files();
        const relative = files.map((path) => ({ path, relative: relativePath(root, path) }));
        const ranked = rankByFuzzy(query, relative, (entry) => entry.relative, MAX_FILE_RESULTS);
        const items = ranked.map(({ item, match }): QuickItem => {
            const name = basename(item.relative);
            const nameStart = item.relative.length - name.length;
            const languageId = this.deps.extensions.languages.detectLanguage(item.path, "");
            const folder = dirname(item.relative);
            return {
                label: name,
                highlights: match.positions.filter((position) => position >= nameStart).map((position) => position - nameStart),
                ...(folder === item.relative || folder === "" ? {} : { description: folder }),
                icon: this.deps.icons.fileIcon(item.path, languageId),
                run: () => this.deps.editors.openFile(item.path),
            };
        });
        return { items, emptyMessage: files.length === 0 ? "This folder has no files" : "No matching files" };
    }

    private commandItems(query: string): QuickResult {
        const entries = this.deps.commands.entries();
        const ranked = rankByFuzzy(query, entries, (entry) => `${entry.category}: ${entry.title}`, entries.length);
        // Without a query, keep the registry's alphabetical order instead of all-zero scores.
        const ordered = query === "" ? entries.map((entry) => ({ item: entry, match: { score: 0, positions: [] as number[] } })) : ranked;
        return {
            items: ordered.map(({ item, match }) => ({
                label: `${item.category}: ${item.title}`,
                highlights: match.positions,
                ...(item.shortcut === null ? {} : { hint: item.shortcut }),
                run: () => this.deps.commands.execute(item.id),
            })),
            emptyMessage: "No matching commands",
        };
    }

    private lineItems(text: string): QuickResult {
        const group = this.deps.editors.activeGroup;
        if (group === null || this.deps.editors.activeEditor === null) {
            return { items: [], emptyMessage: "Open a file to go to a line" };
        }
        const doc = group.view.state.doc;
        const parsed = LINE_COLUMN_PATTERN.exec(text);
        const lineText = parsed?.[1];
        if (parsed === null || lineText === undefined) {
            return { items: [], emptyMessage: `Type a line number between 1 and ${doc.lines}, optionally followed by :column` };
        }
        const lineNumber = Math.min(Math.max(Number(lineText), 1), doc.lines);
        const line = doc.line(lineNumber);
        const column = Math.min(Math.max(Number(parsed[2] ?? "1"), 1), line.length + 1);
        return {
            items: [
                {
                    label: `Go to line ${lineNumber}, column ${column}`,
                    run: () => {
                        const position = line.from + column - 1;
                        group.view.dispatch({ selection: EditorSelection.cursor(position), effects: EditorView.scrollIntoView(position, { y: "center" }) });
                        group.focus();
                    },
                },
            ],
            emptyMessage: "",
        };
    }

    private async symbolItems(query: string): Promise<QuickResult> {
        const active = this.deps.editors.activeEditor;
        if (active === null) {
            return { items: [], emptyMessage: "Open a file to see its symbols" };
        }
        const symbols = await this.deps.symbols.symbolsFor(active.session);
        const items: QuickItem[] = [];
        for (const symbol of symbols) {
            const match = fuzzyMatch(query, symbol.name);
            if (match === null) {
                continue;
            }
            items.push({
                label: symbol.name,
                highlights: match.positions,
                description: `${symbol.kind}, line ${symbol.line}`,
                icon: icon(SYMBOL_ICONS[symbol.kind], `icon symbol-${symbol.kind}`),
                run: () => openLocation(this.deps.editors, this.deps.documents, { path: active.session.path, line: symbol.line, column: symbol.column, length: symbol.name.length }),
            });
        }
        return { items, emptyMessage: symbols.length === 0 ? "No symbols found in this file" : "No matching symbols" };
    }
}
