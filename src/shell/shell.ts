// Views that live in the side bar (a drawer on phones).
export type SideViewId = "explorer" | "search" | "outline" | "extensions";

// Views that live in the panel under the editors.
export type PanelViewId = "terminal" | "output";

// What the rest of the app may ask of a layout, whether the desktop workbench or the phone shell.
export interface Shell {
    readonly element: HTMLElement;
    // Panel views this layout can show (no terminal on phones or in the browser preview).
    readonly panelViews: readonly PanelViewId[];
    // Only the desktop workbench can split; phones show one editor.
    readonly canSplitEditor: boolean;
    showSideView(view: SideViewId, focus: boolean): void;
    // Shows the view, or closes the side bar when that view is already showing.
    toggleSideView(view: SideViewId): void;
    toggleSideBar(): void;
    showPanelView(view: PanelViewId, focus: boolean): void;
    // Shows the view, or closes the panel when that view is already showing.
    togglePanelView(view: PanelViewId): void;
    togglePanel(): void;
    // Shows the welcome card in place of the editors while no folder is open.
    setWelcome(element: HTMLElement, visible: boolean): void;
    resetLayout(): void;
}
