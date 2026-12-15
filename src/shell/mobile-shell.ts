import { cursorCharLeft, cursorCharRight, insertTab, redo, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { DisposableStore, Emitter, toDisposable } from "../core/emitter";
import type { EditorArea } from "../editor/editor-area";
import type { EditorGroup } from "../editor/editor-group";
import { h, iconButton } from "../ui/dom";
import { icon, type IconName } from "../ui/icons";
import type { WorkbenchView } from "../ui/view";
import type { PanelViewId, Shell, SideViewId } from "./shell";

export interface MobileShellDependencies {
    editors: EditorArea;
    explorer: WorkbenchView;
    search: WorkbenchView;
    outline: WorkbenchView;
    extensions: WorkbenchView;
    output: WorkbenchView;
    // The compact status bar, placed between the editor and the coding keys.
    statusbar: HTMLElement;
}

type SheetView = SideViewId | PanelViewId;

interface NavItem {
    view: SideViewId;
    label: string;
    icon: IconName;
}

const NAV_ITEMS: readonly NavItem[] = [
    { view: "explorer", label: "Files", icon: "files" },
    { view: "search", label: "Search", icon: "search" },
    { view: "outline", label: "Outline", icon: "outline" },
    { view: "extensions", label: "Extensions", icon: "extensions" },
];

// Characters that are slow to reach on phone keyboards, offered above the keyboard.
const ACCESSORY_SYMBOLS = ["{", "}", "(", ")", "[", "]", ";", "=", "\"", "'", "<", ">", "/", ":"];

/*
    The phone layout: one editor, views in a bottom sheet opened from the bottom bar, and a row
    of coding keys above the on-screen keyboard while the editor has focus. The sheet takes
    the place of the desktop side bar and panel, so one view shows at a time.
*/
export class MobileShell implements Shell {
    readonly element: HTMLElement;
    readonly onDidChangeLayout = new Emitter<void>();
    readonly panelViews: readonly PanelViewId[] = ["output"];
    readonly canSplitEditor = false;

    private readonly group: EditorGroup;
    private readonly views: ReadonlyMap<SheetView, WorkbenchView>;
    private readonly sheet: HTMLElement;
    private readonly sheetTitle = h("div", { className: "sheet-title" });
    private readonly sheetActions = h("div", { className: "view-actions" });
    private readonly sheetBody = h("div", { className: "sheet-body" });
    private readonly navButtons = new Map<SideViewId, HTMLButtonElement>();
    private readonly accessory: HTMLElement;
    private readonly disposables = new DisposableStore();
    private current: SheetView | null = null;
    private welcome: HTMLElement | null = null;

    constructor(deps: MobileShellDependencies) {
        this.group = deps.editors.activeGroup ?? deps.editors.allGroups[0] ?? deps.editors.createGroup();
        this.views = new Map<SheetView, WorkbenchView>([
            ["explorer", deps.explorer],
            ["search", deps.search],
            ["outline", deps.outline],
            ["extensions", deps.extensions],
            ["output", deps.output],
        ]);
        this.accessory = this.buildAccessory();

        const sheetCard = h(
            "div",
            { className: "sheet card", attrs: { role: "dialog" } },
            h("div", { className: "sheet-handle" }),
            h("div", { className: "sheet-header" }, this.sheetTitle, this.sheetActions, iconButton({ icon: icon("close"), label: "Close", onClick: () => this.closeSheet() })),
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
            button.addEventListener("click", () => this.toggleSheet(item.view));
            this.navButtons.set(item.view, button);
            nav.append(button);
        }

        this.element = h("div", { className: "mobile-shell" }, h("div", { className: "mobile-editor" }, this.group.element), deps.statusbar, this.accessory, nav, this.sheet);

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

    get visibleSideView(): SideViewId | null {
        return this.current === null || this.current === "output" || this.current === "terminal" ? null : this.current;
    }

    get visiblePanelView(): PanelViewId | null {
        return this.current === "output" ? "output" : null;
    }

    showSideView(view: SideViewId, focus: boolean): void {
        this.openSheet(view, focus);
    }

    toggleSideView(view: SideViewId): void {
        if (this.current === view) {
            this.closeSheet();
        } else {
            this.openSheet(view, true);
        }
    }

    // The bottom bar is always there, so this only closes an open sheet or opens the files.
    toggleSideBar(): void {
        if (this.visibleSideView !== null) {
            this.closeSheet();
        } else {
            this.openSheet("explorer", true);
        }
    }

    showPanelView(view: PanelViewId, focus: boolean): void {
        if (this.panelViews.includes(view)) {
            this.openSheet(view, focus);
        }
    }

    togglePanelView(view: PanelViewId): void {
        if (this.current === view) {
            this.closeSheet();
        } else {
            this.showPanelView(view, true);
        }
    }

    togglePanel(): void {
        this.togglePanelView("output");
    }

    // The welcome page covers the whole phone screen until a folder is open.
    setWelcome(element: HTMLElement, visible: boolean): void {
        if (this.welcome !== element) {
            this.welcome?.remove();
            this.welcome = element;
            this.element.prepend(element);
        }
        element.hidden = !visible;
        this.element.classList.toggle("showing-welcome", visible);
        if (visible) {
            this.closeSheet();
        }
    }

    resetLayout(): void {
        this.closeSheet();
    }

    private toggleSheet(view: SheetView): void {
        if (this.current === view) {
            this.closeSheet();
        } else {
            this.openSheet(view, false);
        }
    }

    private openSheet(view: SheetView, focus: boolean): void {
        const content = this.views.get(view);
        if (content === undefined) {
            return;
        }
        if (this.current !== null && this.current !== view) {
            this.views.get(this.current)?.setVisible?.(false);
        }
        this.current = view;
        this.sheetTitle.textContent = NAV_ITEMS.find((item) => item.view === view)?.label ?? content.title;
        this.sheetActions.replaceChildren(...content.actions);
        this.sheetBody.replaceChildren(content.element);
        content.element.hidden = false;
        this.sheet.hidden = false;
        content.setVisible?.(true);
        if (focus) {
            content.focus();
        }
        this.updateNav();
        this.onDidChangeLayout.emit();
    }

    private closeSheet(): void {
        if (this.current === null) {
            return;
        }
        this.views.get(this.current)?.setVisible?.(false);
        this.current = null;
        this.sheet.hidden = true;
        this.updateNav();
        this.onDidChangeLayout.emit();
    }

    private updateNav(): void {
        for (const [view, button] of this.navButtons) {
            const active = this.current === view;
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
