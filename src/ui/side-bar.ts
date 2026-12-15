import { h } from "./dom";
import { icon } from "./icons";
import type { WorkbenchView } from "./view";

/*
    A column with a header (the view's title and its buttons) over one view at a time. The side
    bar and the panel both use it; the panel puts its view picker in the header instead.
*/
export class ViewContainer<K extends string> {
    readonly element: HTMLElement;
    readonly header: HTMLElement;
    private readonly title = h("div", { className: "view-container-title" });
    private readonly actions = h("div", { className: "view-actions" });
    private readonly body = h("div", { className: "view-container-body" });
    private current: K | null = null;

    constructor(
        className: string,
        private readonly views: ReadonlyMap<K, WorkbenchView>,
        extraHeader: HTMLElement | null = null,
    ) {
        this.header = h("div", { className: "view-container-header" }, extraHeader ?? this.title, this.actions);
        for (const view of views.values()) {
            view.element.hidden = true;
            this.body.append(view.element);
        }
        this.element = h("section", { className: `view-container ${className}` }, this.header, this.body);
    }

    get shown(): K | null {
        return this.current;
    }

    show(id: K): void {
        const view = this.views.get(id);
        if (view === undefined || this.current === id) {
            return;
        }
        if (this.current !== null) {
            const previous = this.views.get(this.current);
            if (previous !== undefined) {
                previous.element.hidden = true;
                previous.setVisible?.(false);
            }
        }
        this.current = id;
        view.element.hidden = false;
        this.title.textContent = view.title;
        this.actions.replaceChildren(...view.actions);
        view.setVisible?.(this.isOnScreen());
    }

    // The container itself was shown or hidden; the view inside follows.
    setVisible(visible: boolean): void {
        if (this.current !== null) {
            this.views.get(this.current)?.setVisible?.(visible);
        }
    }

    focus(): void {
        if (this.current !== null) {
            this.views.get(this.current)?.focus();
        }
    }

    private isOnScreen(): boolean {
        return !this.element.hidden && this.element.isConnected;
    }
}

export interface PaneSection {
    view: WorkbenchView;
    // The header text; the Explorer's folder section shows the folder name here.
    title: () => string;
    expanded: boolean;
    onDidToggle?(expanded: boolean): void;
}

/*
    Collapsible sections stacked in one view, such as the folder tree with the Outline under it.
    Open sections share the height; a closed one keeps only its header.
*/
export class PaneStack implements WorkbenchView {
    readonly element: HTMLElement;
    readonly actions: readonly HTMLElement[] = [];
    private readonly rows: Array<{ section: PaneSection; element: HTMLElement; titleText: HTMLElement; header: HTMLButtonElement }> = [];
    private visible = false;

    constructor(
        readonly title: string,
        sections: readonly PaneSection[],
    ) {
        this.element = h("div", { className: "pane-stack" });
        for (const section of sections) {
            const titleText = h("span", { className: "pane-title" });
            const header = h("button", { className: "pane-header", attrs: { type: "button" } }, icon("chevronRight", "icon pane-chevron"), titleText);
            const actions = h("div", { className: "view-actions pane-actions" }, ...section.view.actions);
            const element = h("div", { className: "pane" }, h("div", { className: "pane-header-row" }, header, actions), h("div", { className: "pane-body" }, section.view.element));
            const row = { section, element, titleText, header };
            header.addEventListener("click", () => this.setExpanded(row.section, !row.section.expanded, true));
            this.rows.push(row);
            this.element.append(element);
        }
        this.refresh();
    }

    // Opens a section, for example when Show Outline is run.
    expand(view: WorkbenchView): void {
        const row = this.rows.find((candidate) => candidate.section.view === view);
        if (row !== undefined && !row.section.expanded) {
            this.setExpanded(row.section, true, true);
        }
    }

    // Header text can depend on the open folder, so the owner asks for it to be read again.
    refresh(): void {
        for (const row of this.rows) {
            row.titleText.textContent = row.section.title();
            row.element.classList.toggle("expanded", row.section.expanded);
            row.header.setAttribute("aria-expanded", String(row.section.expanded));
            row.section.view.setVisible?.(this.visible && row.section.expanded);
        }
    }

    focus(): void {
        const first = this.rows.find((row) => row.section.expanded);
        (first?.section.view ?? this.rows[0]?.section.view)?.focus();
    }

    setVisible(visible: boolean): void {
        this.visible = visible;
        for (const row of this.rows) {
            row.section.view.setVisible?.(visible && row.section.expanded);
        }
    }

    private setExpanded(section: PaneSection, expanded: boolean, notify: boolean): void {
        section.expanded = expanded;
        this.refresh();
        if (notify) {
            section.onDidToggle?.(expanded);
        }
    }
}
