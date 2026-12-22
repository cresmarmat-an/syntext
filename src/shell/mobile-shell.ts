import { cursorCharLeft, cursorCharRight, cursorLineDown, cursorLineUp, insertTab, redo, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import type { CommandRegistry } from "../app/command-registry";
import { DisposableStore, toDisposable, type Disposable } from "../core/emitter";
import type { EditorArea } from "../editor/editor-area";
import type { EditorGroup } from "../editor/editor-group";
import { backStack } from "../ui/back-stack";
import { h, iconButton } from "../ui/dom";
import { icon, type IconName } from "../ui/icons";
import { MobileViewport } from "../ui/mobile-viewport";
import { MoreView } from "../ui/panels/more-view";
import { OpenEditorsView } from "../ui/panels/open-editors-view";
import type { WorkbenchView } from "../ui/view";
import type { PanelViewId, Shell, SideViewId } from "./shell";

export interface MobileShellDependencies {
    editors: EditorArea;
    commands: CommandRegistry;
    explorer: WorkbenchView;
    search: WorkbenchView;
    outline: WorkbenchView;
    extensions: WorkbenchView;
    output: WorkbenchView;
    // The compact status bar, shown as a slim line between the screen title and the editor.
    statusbar: HTMLElement;
    fileIcon: (path: string, languageId: string) => Element;
    workspaceRoot: () => string | null;
}

// Everything the sheet can show: the side bar and panel views plus the phone's own lists.
type SheetId = SideViewId | PanelViewId | "tabs" | "more";

type NavId = "explorer" | "search" | "tabs" | "commands" | "more";

interface NavItem {
    id: NavId;
    label: string;
    icon: IconName;
}

const NAV_ITEMS: readonly NavItem[] = [
    { id: "explorer", label: "Files", icon: "files" },
    { id: "search", label: "Search", icon: "search" },
    { id: "tabs", label: "Tabs", icon: "tabs" },
    { id: "commands", label: "Commands", icon: "commandPalette" },
    { id: "more", label: "More", icon: "moreHorizontal" },
];

const SHEET_TITLES: Readonly<Record<SheetId, string>> = {
    explorer: "Files",
    search: "Search",
    outline: "Outline",
    extensions: "Extensions",
    output: "Output",
    terminal: "Terminal",
    tabs: "Open Files",
    more: "More",
};

// Views opened from More light up the More button, so the bar shows where the sheet came from.
const NAV_FOR_SHEET: Readonly<Record<SheetId, NavId>> = {
    explorer: "explorer",
    search: "search",
    tabs: "tabs",
    more: "more",
    outline: "more",
    extensions: "more",
    output: "more",
    terminal: "more",
};

// Characters that are slow to reach on phone keyboards, offered above the keyboard.
const ACCESSORY_SYMBOLS = ["{", "}", "(", ")", "[", "]", ";", "=", "\"", "'", "<", ">", "/", ":"];

// How far the sheet must be dragged down by its top to close it.
const SHEET_DISMISS_PX = 80;

/*
    The large screen title folds into the bar once the text has scrolled this far, and opens
    again only near the top. The gap between the two keeps it from flickering at the edge.
*/
const TITLE_FOLD_PX = 24;
const TITLE_UNFOLD_PX = 4;

/*
    The phone layout: one editor, a bottom bar (a side rail when the phone is held sideways)
    with Files, Search, Tabs, Commands and More, and a sheet that shows one view at a time.
    A row of coding keys sits above the on-screen keyboard while the editor has focus.
    The Android back gesture closes the sheet, and the keyboard closes with its own key.
*/
export class MobileShell implements Shell {
    readonly element: HTMLElement;
    readonly panelViews: readonly PanelViewId[] = ["output"];
    readonly canSplitEditor = false;

    private readonly group: EditorGroup;
    private readonly views: ReadonlyMap<SheetId, WorkbenchView>;
    private readonly openEditors: OpenEditorsView;
    private readonly more: MoreView;
    private readonly main: HTMLElement;
    private readonly sheet: HTMLElement;
    private readonly sheetCard: HTMLElement;
    private readonly sheetTitle = h("div", { className: "sheet-title" });
    private readonly sheetActions = h("div", { className: "view-actions" });
    private readonly sheetBody = h("div", { className: "sheet-body" });
    private readonly navButtons = new Map<NavId, HTMLButtonElement>();
    private readonly tabCount = h("span", { className: "mobile-nav-badge", attrs: { hidden: "" } });
    private readonly disposables = new DisposableStore();
    private readonly viewport: MobileViewport;
    private current: SheetId | null = null;
    private sheetBack: Disposable | null = null;
    private welcome: HTMLElement | null = null;

    constructor(private readonly deps: MobileShellDependencies) {
        this.group = deps.editors.activeGroup ?? deps.editors.allGroups[0] ?? deps.editors.createGroup();
        this.openEditors = new OpenEditorsView({ group: this.group, fileIcon: deps.fileIcon, workspaceRoot: deps.workspaceRoot });
        this.more = new MoreView(deps.commands);
        this.views = new Map<SheetId, WorkbenchView>([
            ["explorer", deps.explorer],
            ["search", deps.search],
            ["outline", deps.outline],
            ["extensions", deps.extensions],
            ["output", deps.output],
            ["tabs", this.openEditors],
            ["more", this.more],
        ]);

        const closeButton = iconButton({ icon: icon("close"), label: "Close", className: "sheet-close", onClick: () => this.closeSheet() });
        const grab = h("div", { className: "sheet-grab" }, h("div", { className: "sheet-handle" }), h("div", { className: "sheet-header" }, this.sheetTitle, this.sheetActions, closeButton));
        this.sheetCard = h("div", { className: "sheet card", attrs: { role: "dialog", "aria-modal": "true" } }, grab, this.sheetBody);
        this.sheet = h("div", { className: "sheet-backdrop", attrs: { hidden: "" } }, this.sheetCard);
        this.sheet.addEventListener("click", (event) => {
            if (event.target === this.sheet) {
                this.closeSheet();
            }
        });
        this.addSwipeToClose(grab);

        /*
            Sheets cover the editor only, so the title bar and the bottom bar stay in reach. The
            status line sits under the screen title, which keeps the bottom of the screen for the
            coding keys and the bottom bar.
        */
        this.main = h("div", { className: "mobile-main" }, deps.statusbar, h("div", { className: "mobile-editor" }, this.group.element), this.buildAccessory(), this.sheet);
        this.element = h("div", { className: "mobile-shell" }, this.main, this.buildNav());

        this.viewport = this.disposables.add(new MobileViewport(document.documentElement));
        this.disposables.add(this.openEditors.onDidPick.on(() => this.closeSheet()));
        this.disposables.add(this.more.onWillRun.on(() => this.closeSheet()));
        // Opening a file from the sheet means the user wants to read it, so the sheet gets out of the way.
        this.disposables.add(deps.editors.onDidChangeActiveEditor.on(() => this.closeSheet()));
        this.disposables.add(this.group.onDidChangeTabs.on(() => this.renderTabCount()));
        this.renderTabCount();
        this.trackEditorFocus();
        this.trackTitleFold();
    }

    dispose(): void {
        this.closeSheet();
        this.openEditors.dispose();
        this.more.dispose();
        this.disposables.dispose();
    }

    showSideView(view: SideViewId, focus: boolean): void {
        this.openSheet(view, focus);
    }

    toggleSideView(view: SideViewId): void {
        this.toggleSheet(view, true);
    }

    // The bottom bar is always there, so this only closes an open sheet or opens the files.
    toggleSideBar(): void {
        if (this.current !== null) {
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
        if (this.panelViews.includes(view)) {
            this.toggleSheet(view, true);
        }
    }

    togglePanel(): void {
        this.togglePanelView("output");
    }

    // The welcome page takes the editor's place until a folder is open; the bar stays usable.
    setWelcome(element: HTMLElement, visible: boolean): void {
        if (this.welcome !== element) {
            this.welcome?.remove();
            this.welcome = element;
            this.main.prepend(element);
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

    private buildNav(): HTMLElement {
        const nav = h("nav", { className: "mobile-nav", attrs: { "aria-label": "Views" } });
        for (const item of NAV_ITEMS) {
            const iconSlot = h("span", { className: "mobile-nav-icon" }, icon(item.icon), item.id === "tabs" ? this.tabCount : null);
            const button = h("button", { className: "mobile-nav-button", attrs: { type: "button" } }, iconSlot, h("span", { className: "mobile-nav-label", text: item.label }));
            button.addEventListener("click", () => this.onNavClick(item.id));
            this.navButtons.set(item.id, button);
            nav.append(button);
        }
        return nav;
    }

    private onNavClick(id: NavId): void {
        if (id === "commands") {
            this.closeSheet();
            this.deps.commands.execute("workbench.commandPalette");
            return;
        }
        // Tapping More while a view opened from it is showing goes back to the More list.
        if (id === "more" && this.current !== null && this.current !== "more" && NAV_FOR_SHEET[this.current] === "more") {
            this.openSheet("more", false);
            return;
        }
        this.toggleSheet(id, false);
    }

    private toggleSheet(id: SheetId, focus: boolean): void {
        if (this.current === id) {
            this.closeSheet();
        } else {
            this.openSheet(id, focus);
        }
    }

    private openSheet(id: SheetId, focus: boolean): void {
        const content = this.views.get(id);
        if (content === undefined) {
            return;
        }
        if (this.current !== null && this.current !== id) {
            this.views.get(this.current)?.setVisible?.(false);
        }
        // The keyboard would cover the sheet, so the editor lets go of it first.
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && this.group.element.contains(focused)) {
            focused.blur();
        }
        this.current = id;
        this.sheetTitle.textContent = SHEET_TITLES[id];
        this.sheetCard.setAttribute("aria-label", SHEET_TITLES[id]);
        this.sheetActions.replaceChildren(...content.actions);
        this.sheetBody.replaceChildren(content.element);
        content.element.hidden = false;
        this.sheet.hidden = false;
        this.sheetCard.style.transform = "";
        content.setVisible?.(true);
        this.sheetBack ??= backStack.push(() => this.closeSheet());
        if (focus) {
            content.focus();
        }
        this.updateNav();
    }

    private closeSheet(): void {
        if (this.current === null) {
            return;
        }
        this.views.get(this.current)?.setVisible?.(false);
        this.current = null;
        this.sheet.hidden = true;
        this.sheetBack?.dispose();
        this.sheetBack = null;
        this.updateNav();
    }

    private updateNav(): void {
        const active = this.current === null ? null : NAV_FOR_SHEET[this.current];
        for (const [id, button] of this.navButtons) {
            button.classList.toggle("active", id === active);
            button.setAttribute("aria-pressed", String(id === active));
        }
    }

    private renderTabCount(): void {
        const count = this.group.tabSummaries.length;
        this.tabCount.hidden = count === 0;
        this.tabCount.textContent = count > 99 ? "99+" : String(count);
        this.navButtons.get("tabs")?.setAttribute("aria-label", count === 0 ? "Tabs" : `Tabs, ${count} open`);
    }

    // Dragging the sheet down by its top far enough closes it, as on other Android sheets.
    private addSwipeToClose(grab: HTMLElement): void {
        let startY: number | null = null;
        let pointerId = -1;
        const reset = (): void => {
            startY = null;
            this.sheetCard.style.transform = "";
            this.sheetCard.classList.remove("dragging");
        };
        grab.addEventListener("pointerdown", (event) => {
            if (event.pointerType !== "touch" || (event.target instanceof Element && event.target.closest("button") !== null)) {
                return;
            }
            startY = event.clientY;
            pointerId = event.pointerId;
            grab.setPointerCapture(pointerId);
            this.sheetCard.classList.add("dragging");
        });
        grab.addEventListener("pointermove", (event) => {
            if (startY === null || event.pointerId !== pointerId) {
                return;
            }
            this.sheetCard.style.transform = `translateY(${Math.max(0, event.clientY - startY)}px)`;
        });
        grab.addEventListener("pointerup", (event) => {
            if (startY === null || event.pointerId !== pointerId) {
                return;
            }
            const distance = event.clientY - startY;
            reset();
            if (distance >= SHEET_DISMISS_PX) {
                this.closeSheet();
            }
        });
        grab.addEventListener("pointercancel", reset);
    }

    /*
        While the keyboard is up, the coding keys take the bottom bar's place. Once the keyboard
        is put away (its own key or Back), the bar returns even though the editor keeps focus.
    */
    private trackEditorFocus(): void {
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
        // The caret stays in view when the keyboard takes away part of the screen.
        this.disposables.add(
            this.viewport.onDidChangeKeyboard.on((open) => {
                if (open && this.group.element.contains(document.activeElement)) {
                    const view = this.group.view;
                    requestAnimationFrame(() => view.dispatch({ scrollIntoView: true }));
                }
            }),
        );
    }

    // Marks the shell as scrolled, which folds the large title in the bar above into a small one.
    private trackTitleFold(): void {
        const update = (scrollTop: number): void => {
            const folded = this.element.classList.contains("scrolled");
            if (!folded && scrollTop > TITLE_FOLD_PX) {
                this.element.classList.add("scrolled");
            } else if (folded && scrollTop < TITLE_UNFOLD_PX) {
                this.element.classList.remove("scrolled");
            }
        };
        const onScroll = (event: Event): void => {
            if (event.target === this.group.view.scrollDOM) {
                update(this.group.view.scrollDOM.scrollTop);
            }
        };
        // Scroll events do not bubble, so the group listens while they travel down to the editor.
        this.group.element.addEventListener("scroll", onScroll, { capture: true, passive: true });
        this.disposables.add(toDisposable(() => this.group.element.removeEventListener("scroll", onScroll, { capture: true })));
        this.disposables.add(
            this.deps.editors.onDidChangeActiveEditor.on(() => {
                this.element.classList.remove("scrolled");
                update(this.group.view.scrollDOM.scrollTop);
            }),
        );
    }

    private buildAccessory(): HTMLElement {
        const run = (command: (view: EditorView) => boolean) => () => {
            command(this.group.view);
        };
        const commandKey = (iconName: IconName, label: string, onPress: () => void): HTMLButtonElement => {
            const button = iconButton({ icon: icon(iconName), label, className: "accessory-key", onClick: onPress });
            keepEditorFocus(button);
            return button;
        };
        const symbolKey = (symbol: string): HTMLButtonElement => {
            const button = h("button", { className: "accessory-key symbol", text: symbol, attrs: { type: "button" } });
            keepEditorFocus(button);
            button.addEventListener("click", () => {
                const view = this.group.view;
                view.dispatch(view.state.replaceSelection(symbol), { scrollIntoView: true });
            });
            return button;
        };
        return h(
            "div",
            { className: "key-accessory" },
            commandKey("keyboardHide", "Hide Keyboard", () => this.group.view.contentDOM.blur()),
            h(
                "div",
                { className: "key-accessory-scroll" },
                commandKey("keyboardTab", "Tab", run(insertTab)),
                commandKey("undo", "Undo", run(undo)),
                commandKey("redo", "Redo", run(redo)),
                commandKey("arrowLeft", "Cursor Left", run(cursorCharLeft)),
                commandKey("arrowUp", "Cursor Up", run(cursorLineUp)),
                commandKey("arrowDown", "Cursor Down", run(cursorLineDown)),
                commandKey("arrowRight", "Cursor Right", run(cursorCharRight)),
                ...ACCESSORY_SYMBOLS.map(symbolKey),
            ),
        );
    }
}

// Pressing an accessory key must not take focus from the editor, or the keyboard would close.
function keepEditorFocus(button: HTMLElement): void {
    button.addEventListener("pointerdown", (event) => event.preventDefault());
    button.addEventListener("mousedown", (event) => event.preventDefault());
}
