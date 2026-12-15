import { Emitter } from "../core/emitter";
import { h, iconButton } from "./dom";
import { icon } from "./icons";
import { ViewContainer } from "./side-bar";
import type { WorkbenchView } from "./view";

export interface BottomPanelOptions<K extends string> {
    views: ReadonlyMap<K, WorkbenchView>;
    onDidPick(view: K): void;
    onDidToggleMaximized(): void;
    onDidClose(): void;
}

/*
    The panel under the editors: one tab per view (Terminal, Output), then the shown view's own
    buttons, then Maximize and Close for the whole panel.
*/
export class BottomPanel<K extends string> {
    readonly element: HTMLElement;
    readonly onDidChangeView = new Emitter<K>();
    private readonly container: ViewContainer<K>;
    private readonly tabs = new Map<K, HTMLButtonElement>();
    private readonly maximizeButton: HTMLButtonElement;

    constructor(options: BottomPanelOptions<K>) {
        const tabRow = h("div", { className: "panel-view-tabs", attrs: { role: "tablist" } });
        for (const [id, view] of options.views) {
            const tab = h("button", { className: "panel-view-tab", text: view.title, attrs: { type: "button", role: "tab" } });
            tab.addEventListener("click", () => options.onDidPick(id));
            this.tabs.set(id, tab);
            tabRow.append(tab);
        }
        this.container = new ViewContainer("bottom-panel", options.views, tabRow);
        this.maximizeButton = iconButton({ icon: icon("maximizePanel"), label: "Maximize Panel", onClick: () => options.onDidToggleMaximized() });
        const close = iconButton({ icon: icon("close"), label: "Close Panel", onClick: () => options.onDidClose() });
        this.container.header.append(h("div", { className: "view-actions panel-frame-actions" }, this.maximizeButton, close));
        this.element = this.container.element;
    }

    get shown(): K | null {
        return this.container.shown;
    }

    show(id: K): void {
        this.container.show(id);
        for (const [tabId, tab] of this.tabs) {
            const selected = tabId === id;
            tab.classList.toggle("selected", selected);
            tab.setAttribute("aria-selected", String(selected));
        }
        this.onDidChangeView.emit(id);
    }

    setVisible(visible: boolean): void {
        this.container.setVisible(visible);
    }

    focus(): void {
        this.container.focus();
    }

    setMaximized(maximized: boolean): void {
        this.maximizeButton.replaceChildren(icon(maximized ? "restorePanel" : "maximizePanel"));
        const label = maximized ? "Restore Panel Size" : "Maximize Panel";
        this.maximizeButton.title = label;
        this.maximizeButton.setAttribute("aria-label", label);
    }
}
