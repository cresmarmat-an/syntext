import { backStack } from "./back-stack";
import { h } from "./dom";
import { icon, type IconName } from "./icons";

export interface MenuAction {
    label: string;
    run: () => void;
    icon?: IconName;
    // Shown at the right, for example "F2".
    shortcut?: string;
    disabled?: boolean;
    danger?: boolean;
}

// An entry that opens a second menu beside it, as File or View in the app menu.
export interface Submenu {
    label: string;
    items: readonly MenuItem[];
}

export type MenuItem = MenuAction | Submenu | "separator";

// Room kept between the menu and the window edge.
const VIEWPORT_MARGIN_PX = 6;
// How long the pointer rests on an entry before its submenu opens or another one closes.
const SUBMENU_HOVER_DELAY_MS = 150;

let openMenu: { close: () => void } | null = null;

function isSubmenu(item: MenuAction | Submenu): item is Submenu {
    return "items" in item;
}

/*
    One level of a menu: its element, plus the submenu opened from it if any. Levels after
    the first open beside the entry that opened them.
*/
class MenuLevel {
    readonly element = h("div", { className: "context-menu card", attrs: { role: "menu" } });
    private readonly buttons: HTMLButtonElement[] = [];
    private child: { level: MenuLevel; opener: HTMLButtonElement } | null = null;
    private hoverTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(
        items: readonly MenuItem[],
        private readonly closeAll: () => void,
        private readonly parent: MenuLevel | null,
    ) {
        for (const item of items) {
            if (item === "separator") {
                this.element.append(h("div", { className: "context-menu-separator", attrs: { role: "separator" } }));
                continue;
            }
            const button = isSubmenu(item) ? this.submenuButton(item) : this.actionButton(item);
            this.buttons.push(button);
            this.element.append(button);
        }
        this.element.addEventListener("keydown", (event) => this.handleKey(event));
    }

    // True when the node is inside this level or a submenu opened from it.
    contains(node: Node): boolean {
        return this.element.contains(node) || (this.child?.level.contains(node) ?? false);
    }

    /*
        Shows the level at a point, kept inside the window. A submenu passes the left edge of
        its opener, so it can open on that side when there is no room on the right.
    */
    place(x: number, y: number, openerLeft: number | null): void {
        document.body.append(this.element);
        const bounds = this.element.getBoundingClientRect();
        let left = Math.max(VIEWPORT_MARGIN_PX, Math.min(x, window.innerWidth - bounds.width - VIEWPORT_MARGIN_PX));
        if (openerLeft !== null && x + bounds.width + VIEWPORT_MARGIN_PX > window.innerWidth) {
            left = Math.max(VIEWPORT_MARGIN_PX, openerLeft - bounds.width);
        }
        const fitsBelow = y + bounds.height + VIEWPORT_MARGIN_PX <= window.innerHeight;
        const top = fitsBelow ? y : Math.max(VIEWPORT_MARGIN_PX, openerLeft === null ? y - bounds.height : window.innerHeight - bounds.height - VIEWPORT_MARGIN_PX);
        this.element.style.left = `${left}px`;
        this.element.style.top = `${top}px`;
    }

    focusFirst(): void {
        this.enabled()[0]?.focus();
    }

    remove(): void {
        this.closeChild();
        this.cancelHover();
        this.element.remove();
    }

    private actionButton(item: MenuAction): HTMLButtonElement {
        const button = h(
            "button",
            { className: `context-menu-item${item.danger === true ? " danger" : ""}`, attrs: { type: "button", role: "menuitem" } },
            item.icon === undefined ? h("span", { className: "context-menu-icon" }) : icon(item.icon, "icon context-menu-icon"),
            h("span", { className: "context-menu-label", text: item.label }),
            item.shortcut === undefined ? null : h("span", { className: "context-menu-shortcut", text: item.shortcut }),
        );
        button.disabled = item.disabled === true;
        button.addEventListener("click", () => {
            this.closeAll();
            item.run();
        });
        button.addEventListener("pointerenter", () => this.scheduleHover(null));
        return button;
    }

    private submenuButton(item: Submenu): HTMLButtonElement {
        const button = h(
            "button",
            { className: "context-menu-item has-submenu", attrs: { type: "button", role: "menuitem", "aria-haspopup": "menu", "aria-expanded": "false" } },
            h("span", { className: "context-menu-icon" }),
            h("span", { className: "context-menu-label", text: item.label }),
            icon("chevronRight", "icon context-menu-chevron"),
        );
        button.disabled = item.items.length === 0;
        button.addEventListener("click", () => this.openChild(item, button, true));
        button.addEventListener("pointerenter", () => this.scheduleHover({ item, button }));
        return button;
    }

    // Pointing at another entry opens its submenu, or closes the open one, after a short rest.
    private scheduleHover(target: { item: Submenu; button: HTMLButtonElement } | null): void {
        this.cancelHover();
        if (target !== null && this.child?.opener === target.button) {
            return;
        }
        this.hoverTimer = setTimeout(() => {
            this.hoverTimer = null;
            if (target === null) {
                this.closeChild();
            } else {
                this.openChild(target.item, target.button, false);
            }
        }, SUBMENU_HOVER_DELAY_MS);
    }

    private cancelHover(): void {
        if (this.hoverTimer !== null) {
            clearTimeout(this.hoverTimer);
            this.hoverTimer = null;
        }
    }

    private openChild(item: Submenu, opener: HTMLButtonElement, focus: boolean): void {
        this.cancelHover();
        if (this.child?.opener !== opener) {
            this.closeChild();
            const level = new MenuLevel(item.items, this.closeAll, this);
            const bounds = opener.getBoundingClientRect();
            level.place(bounds.right, bounds.top, bounds.left);
            opener.classList.add("open");
            opener.setAttribute("aria-expanded", "true");
            this.child = { level, opener };
        }
        if (focus) {
            this.child?.level.focusFirst();
        }
    }

    private closeChild(): void {
        if (this.child === null) {
            return;
        }
        this.child.opener.classList.remove("open");
        this.child.opener.setAttribute("aria-expanded", "false");
        this.child.level.remove();
        this.child = null;
    }

    private closeChildAndFocusOpener(): void {
        const opener = this.child?.opener ?? null;
        this.closeChild();
        opener?.focus();
    }

    private enabled(): HTMLButtonElement[] {
        return this.buttons.filter((button) => !button.disabled);
    }

    private moveFocus(delta: number): void {
        const candidates = this.enabled();
        if (candidates.length === 0) {
            return;
        }
        const current = candidates.indexOf(document.activeElement as HTMLButtonElement);
        const next = current < 0 ? (delta > 0 ? 0 : candidates.length - 1) : (current + delta + candidates.length) % candidates.length;
        candidates[next]?.focus();
    }

    private handleKey(event: KeyboardEvent): void {
        const focused = document.activeElement;
        if (!(focused instanceof HTMLButtonElement) || !this.buttons.includes(focused)) {
            return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            this.moveFocus(event.key === "ArrowDown" ? 1 : -1);
        } else if (event.key === "ArrowRight" && focused.classList.contains("has-submenu")) {
            focused.click();
        } else if ((event.key === "ArrowLeft" || event.key === "Escape") && this.parent !== null) {
            this.parent.closeChildAndFocusOpener();
        } else if (event.key === "Escape" || event.key === "Tab") {
            this.closeAll();
        } else {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
    }
}

/*
    A small popup menu at a screen point, used for right-click, long-press and the app menu.
    Arrow keys move through the entries, Right opens a submenu and Left closes it, Enter runs
    an action, and Escape, a click outside or a scroll closes it. One menu is open at a time.
*/
export function showContextMenu(items: readonly MenuItem[], x: number, y: number, onClose?: () => void): void {
    openMenu?.close();
    const dismissOutside = (event: Event): void => {
        if (!(event.target instanceof Node) || !root.contains(event.target)) {
            close();
        }
    };
    const dismiss = (): void => close();
    const close = (): void => {
        if (openMenu !== handle) {
            return;
        }
        openMenu = null;
        document.removeEventListener("pointerdown", dismissOutside, true);
        window.removeEventListener("blur", dismiss);
        window.removeEventListener("resize", dismiss);
        document.removeEventListener("scroll", dismiss, true);
        root.remove();
        back.dispose();
        onClose?.();
    };
    const handle = { close };
    const back = backStack.push(close);
    const root = new MenuLevel(items, close, null);
    openMenu = handle;
    root.place(x, y, null);

    document.addEventListener("pointerdown", dismissOutside, true);
    window.addEventListener("blur", dismiss);
    window.addEventListener("resize", dismiss);
    document.addEventListener("scroll", dismiss, true);
    root.focusFirst();
}
