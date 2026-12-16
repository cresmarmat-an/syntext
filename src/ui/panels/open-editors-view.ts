import { Emitter, DisposableStore } from "../../core/emitter";
import { basename, dirname, isSameOrInside, relativePath } from "../../core/paths";
import type { EditorGroup, TabSummary } from "../../editor/editor-group";
import { h, iconButton } from "../dom";
import { icon } from "../icons";
import type { WorkbenchView } from "../view";

export interface OpenEditorsDependencies {
    group: EditorGroup;
    fileIcon: (path: string, languageId: string) => Element;
    workspaceRoot: () => string | null;
}

/*
    The phone's Tabs sheet: every open file as a full-width row, so switching and closing do
    not depend on hitting a small tab. A tap shows the file; the button at the end closes it.
*/
export class OpenEditorsView implements WorkbenchView {
    readonly title = "Open Files";
    readonly element: HTMLElement;
    readonly actions: readonly HTMLElement[];
    // Fired after a row was tapped and its file is showing.
    readonly onDidPick = new Emitter<void>();
    private readonly list = h("div", { className: "open-editors-list", attrs: { role: "list" } });
    private readonly disposables = new DisposableStore();
    private visible = false;

    constructor(private readonly deps: OpenEditorsDependencies) {
        this.element = h("div", { className: "open-editors-view" }, this.list);
        this.actions = [
            iconButton({ icon: icon("save"), label: "Close Saved Files", onClick: () => void deps.group.closeSaved() }),
            iconButton({ icon: icon("trash"), label: "Close All Files", onClick: () => void deps.group.closeAll() }),
        ];
        this.disposables.add(
            deps.group.onDidChangeTabs.on(() => {
                if (this.visible) {
                    this.render();
                }
            }),
        );
    }

    focus(): void {
        this.list.querySelector<HTMLElement>(".open-editor-row.active .open-editor-main")?.focus({ preventScroll: true });
    }

    setVisible(visible: boolean): void {
        this.visible = visible;
        if (visible) {
            this.render();
        }
    }

    dispose(): void {
        this.disposables.dispose();
        this.onDidPick.clear();
    }

    private render(): void {
        const tabs = this.deps.group.tabSummaries;
        if (tabs.length === 0) {
            this.list.replaceChildren(h("div", { className: "panel-empty", text: "No open files. Open one from Files or Go to File." }));
            return;
        }
        this.list.replaceChildren(...tabs.map((tab) => this.renderRow(tab)));
        this.list.querySelector(".open-editor-row.active")?.scrollIntoView({ block: "nearest" });
    }

    private renderRow(tab: TabSummary): HTMLElement {
        const name = basename(tab.path);
        const main = h(
            "button",
            { className: "open-editor-main", attrs: { type: "button", "aria-current": String(tab.active) } },
            this.deps.fileIcon(tab.path, tab.languageId),
            h("span", { className: "open-editor-text" }, h("span", { className: "open-editor-name", text: name }), h("span", { className: "open-editor-folder", text: this.folderLabel(tab) })),
            tab.dirty ? h("span", { className: "open-editor-dirty", title: "Unsaved changes" }, icon("circle")) : null,
        );
        main.title = tab.path;
        main.addEventListener("click", () => {
            this.deps.group.activatePath(tab.path);
            this.onDidPick.emit();
        });
        const close = iconButton({ icon: icon("close"), label: `Close ${name}`, className: "open-editor-close", onClick: () => void this.deps.group.closePath(tab.path) });
        return h("div", { className: `open-editor-row${tab.active ? " active" : ""}`, attrs: { role: "listitem" } }, main, close);
    }

    // The folder inside the open folder, so two files with one name can be told apart.
    private folderLabel(tab: TabSummary): string {
        const root = this.deps.workspaceRoot();
        const folder = dirname(tab.path);
        let label = folder;
        if (root !== null && isSameOrInside(root, folder)) {
            const inside = relativePath(root, folder);
            label = inside === "" ? basename(root) : inside;
        }
        return tab.readOnly ? `${label}, read-only` : label;
    }
}
