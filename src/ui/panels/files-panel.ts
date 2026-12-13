import { h } from "../dom";
import { TabRow } from "../tab-row";
import { ExplorerView, type ExplorerDependencies } from "./explorer-view";
import { OutlineView, type OutlineDependencies } from "./outline-view";
import { SearchView, type SearchDependencies } from "./search-view";

export type FilesTab = "explorer" | "search" | "outline";

export type FilesPanelDependencies = ExplorerDependencies & SearchDependencies & OutlineDependencies;

// The Files card: explorer, workspace search and outline behind one tab row.
export class FilesPanel {
    readonly element: HTMLElement;
    readonly explorer: ExplorerView;
    readonly search: SearchView;
    readonly outline: OutlineView;
    private readonly tabs: TabRow<FilesTab>;
    private readonly views: Record<FilesTab, HTMLElement>;

    constructor(deps: FilesPanelDependencies, showTabs = true) {
        this.explorer = new ExplorerView(deps);
        this.search = new SearchView(deps);
        this.outline = new OutlineView(deps);
        this.views = { explorer: this.explorer.element, search: this.search.element, outline: this.outline.element };
        this.tabs = new TabRow<FilesTab>(
            [
                { id: "explorer", label: "Explorer", icon: "files" },
                { id: "search", label: "Search", icon: "search" },
                { id: "outline", label: "Outline", icon: "outline" },
            ],
            "explorer",
        );
        this.tabs.onDidSelect.on((tab) => this.update(tab));
        // Picking a view by hand is a request to use it, so it takes the keyboard.
        this.tabs.onDidClick.on((tab) => this.focusView(tab));
        const content = h("div", { className: "panel-views" }, ...Object.values(this.views));
        this.element = h("div", { className: "files-panel panel-body" }, showTabs ? this.tabs.element : null, content);
        this.update(this.tabs.selected);
    }

    get selectedTab(): FilesTab {
        return this.tabs.selected;
    }

    show(tab: FilesTab, focus: boolean): void {
        this.tabs.select(tab);
        this.update(tab);
        if (focus) {
            this.focusView(tab);
        }
    }

    private focusView(tab: FilesTab): void {
        if (tab === "explorer") {
            this.explorer.focus();
        } else if (tab === "search") {
            this.search.focus();
        } else {
            this.outline.focus();
        }
    }

    dispose(): void {
        this.explorer.dispose();
        this.search.dispose();
        this.outline.dispose();
    }

    private update(tab: FilesTab): void {
        for (const [id, view] of Object.entries(this.views)) {
            view.hidden = id !== tab;
        }
        this.outline.setVisible(tab === "outline");
    }
}
