import { cursorCharLeft, cursorCharRight, insertTab, redo, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { DisposableStore, Emitter, toDisposable } from "../core/emitter";
import type { EditorArea } from "../editor/editor-area";
import type { EditorGroup } from "../editor/editor-group";
import { h, iconButton } from "../ui/dom";
import { icon, type IconName } from "../ui/icons";
import type { ExtensionsPanel } from "../ui/panels/extensions-panel";
import type { FilesPanel, FilesTab } from "../ui/panels/files-panel";
import type { PanelKind, Shell } from "./shell";

export interface MobileShellDependencies {
    editors: EditorArea;
    files: FilesPanel;
    extensions: ExtensionsPanel;
    // The compact status bar, placed between the editor and the coding keys.
    statusbar: HTMLElement;
}

type SheetContent = { kind: "files"; tab: FilesTab } | { kind: "extensions" };

interface NavItem {
    label: string;
    icon: IconName;
    content: SheetContent;
}

const NAV_ITEMS: readonly NavItem[] = [
    { label: "Files", icon: "files", content: { kind: "files", tab: "explorer" } },
    { label: "Search", icon: "search", content: { kind: "files", tab: "search" } },
    { label: "Outline", icon: "outline", content: { kind: "files", tab: "outline" } },
    { label: "Extensions", icon: "extensions", content: { kind: "extensions" } },
];

// Characters that are slow to reach on phone keyboards, offered above the keyboard.
const ACCESSORY_SYMBOLS = ["{", "}", "(", ")", "[", "]", ";", "=", "\"", "'", "<", ">", "/", ":"];

/*
    The phone layout: one editor card, panels in a bottom sheet opened from the bottom bar,
    and a row of coding keys above the on-screen keyboard while the editor has focus.
*/
export class MobileShell implements Shell {
    readonly element: HTMLElement;
    readonly onDidChangePanels = new Emitter<void>();
    readonly availablePanels: readonly PanelKind[] = ["files", "extensions"];
    readonly canSplitEditor = false;

    private readonly group: EditorGroup;
    private readonly sheet: HTMLElement;
    private readonly sheetTitle = h("div", { className: "sheet-title" });
    private readonly sheetBody = h("div", { className: "sheet-body" });
    private readonly navButtons = new Map<NavItem, HTMLButtonElement>();
    private readonly accessory: HTMLElement;
    private readonly disposables = new DisposableStore();
    private current: SheetContent | null = null;

    constructor(private readonly deps: MobileShellDependencies) {
        this.group = deps.editors.activeGroup ?? deps.editors.allGroups[0] ?? deps.editors.createGroup();
        this.accessory = this.buildAccessory();

        const sheetCard = h(
            "div",
            { className: "sheet card", attrs: { role: "dialog" } },
            h("div", { className: "sheet-handle" }),
            h("div", { className: "sheet-header" }, this.sheetTitle, iconButton({ icon: icon("close"), label: "Close", onClick: () => this.closeSheet() })),
            this.sheetBody,
        );
        this.sheet = h("div", { className: "sheet-backdrop", attrs: { hidden: "" } }, sheetCard);
        this.sheet.addEventListener("click", (event) => {
            if (event.target === this.sheet) {
                this.closeSheet();
            }
        });

        const nav = h("nav", { className: "mobile-nav" });
        for (const item of NAV_ITEMS) {
            const button = h("button", { className: "mobile-nav-button", attrs: { type: "button" } }, icon(item.icon), h("span", { text: item.label }));
            button.addEventListener("click", () => this.toggleSheet(item.content));
            this.navButtons.set(item, button);
            nav.append(button);
        }

        this.element = h("div", { className: "mobile-shell" }, h("div", { className: "mobile-editor card" }, this.group.element), deps.statusbar, this.accessory, nav, this.sheet);

        // Opening a file from the sheet means the user wants to read it, so the sheet gets out of the way.
        this.disposables.add(deps.editors.onDidChangeActiveEditor.on(() => this.closeSheet()));
        const onFocusIn = (): void => this.element.classList.add("editor-focused");
        const onFocusOut = (): void => this.element.classList.remove("editor-focused");
        this.group.element.addEventListener("focusin", onFocusIn);
        this.group.element.addEventListener("focusout", onFocusOut);
        this.disposables.add(
            toDisposable(() => {
                this.group.element.removeEventListener("focusin", onFocusIn);
                this.group.element.removeEventListener("focusout", onFocusOut);
            }),
        );
    }

    dispose(): void {
        this.disposables.dispose();
    }

    isPanelVisible(kind: PanelKind): boolean {
        return this.current?.kind === kind;
    }

    togglePanel(kind: PanelKind): void {
        if (this.isPanelVisible(kind)) {
            this.closeSheet();
        } else {
            this.showPanel(kind, true);
        }
    }

    showPanel(kind: PanelKind, focus: boolean): void {
        if (kind === "files") {
            this.showFilesTab(this.deps.files.selectedTab, focus);
        } else if (kind === "extensions") {
            this.openSheet({ kind: "extensions" }, focus);
        }
    }

    showFilesTab(tab: FilesTab, focus: boolean): void {
        this.openSheet({ kind: "files", tab }, focus);
    }

    resetLayout(): void {
        this.closeSheet();
    }

    private toggleSheet(content: SheetContent): void {
        if (this.current !== null && sameContent(this.current, content)) {
            this.closeSheet();
        } else {
            this.openSheet(content, false);
        }
    }

    private openSheet(content: SheetContent, focus: boolean): void {
        this.current = content;
        if (content.kind === "files") {
            this.deps.files.show(content.tab, focus);
            this.sheetTitle.textContent = NAV_ITEMS.find((item) => sameContent(item.content, content))?.label ?? "Files";
            this.sheetBody.replaceChildren(this.deps.files.element);
        } else {
            this.sheetTitle.textContent = "Extensions";
            this.sheetBody.replaceChildren(this.deps.extensions.element);
        }
        this.sheet.hidden = false;
        this.updateNav();
        this.onDidChangePanels.emit();
    }

    private closeSheet(): void {
        if (this.current === null) {
            return;
        }
        this.current = null;
        this.sheet.hidden = true;
        this.updateNav();
        this.onDidChangePanels.emit();
    }

    private updateNav(): void {
        for (const [item, button] of this.navButtons) {
            const active = this.current !== null && sameContent(item.content, this.current);
            button.classList.toggle("active", active);
            button.setAttribute("aria-pressed", String(active));
        }
    }

    private buildAccessory(): HTMLElement {
        const run = (command: (view: EditorView) => boolean) => () => {
            command(this.group.view);
        };
        const commandKey = (iconName: IconName, label: string, command: (view: EditorView) => boolean): HTMLButtonElement => {
            const button = iconButton({ icon: icon(iconName), label, className: "accessory-key", onClick: run(command) });
            keepEditorFocus(button);
            return button;
        };
        const symbolKey = (symbol: string): HTMLButtonElement => {
            const button = h("button", { className: "accessory-key symbol", text: symbol, attrs: { type: "button" } });
            keepEditorFocus(button);
            button.addEventListener("click", () => {
                const view = this.group.view;
                view.dispatch(view.state.replaceSelection(symbol));
            });
            return button;
        };
        return h(
            "div",
            { className: "key-accessory" },
            commandKey("keyboardTab", "Tab", insertTab),
            commandKey("undo", "Undo", undo),
            commandKey("redo", "Redo", redo),
            commandKey("arrowLeft", "Cursor Left", cursorCharLeft),
            commandKey("arrowRight", "Cursor Right", cursorCharRight),
            h("div", { className: "key-accessory-symbols" }, ...ACCESSORY_SYMBOLS.map(symbolKey)),
        );
    }
}

// Pressing an accessory key must not take focus from the editor, or the keyboard would close.
function keepEditorFocus(button: HTMLElement): void {
    button.addEventListener("pointerdown", (event) => event.preventDefault());
    button.addEventListener("mousedown", (event) => event.preventDefault());
}

function sameContent(a: SheetContent, b: SheetContent): boolean {
    return a.kind === b.kind && (a.kind !== "files" || b.kind !== "files" || a.tab === b.tab);
}
