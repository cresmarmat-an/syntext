import type { Emitter } from "../core/emitter";
import type { FilesTab } from "../ui/panels/files-panel";

export type PanelKind = "files" | "terminal" | "extensions";

// What the rest of the app may ask of a layout, whether the desktop dock or the phone shell.
export interface Shell {
    readonly element: HTMLElement;
    readonly onDidChangePanels: Emitter<void>;
    // Panel kinds this layout can show (no terminal on phones or in the browser preview).
    readonly availablePanels: readonly PanelKind[];
    isPanelVisible(kind: PanelKind): boolean;
    togglePanel(kind: PanelKind): void;
    showPanel(kind: PanelKind, focus: boolean): void;
    showFilesTab(tab: FilesTab, focus: boolean): void;
    // Only the desktop dock can split; phones show one editor.
    readonly canSplitEditor: boolean;
    resetLayout(): void;
}
