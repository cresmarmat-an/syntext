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

export type MenuItem = MenuAction | "separator";

// Room kept between the menu and the window edge.
const VIEWPORT_MARGIN_PX = 6;

let openMenu: { close: () => void } | null = null;

/*
    A small popup menu at a screen point, used for right-click and long-press. Arrow keys move
    through the actions, Enter runs one, and Escape, a click outside or a scroll closes it.
    Only one menu is open at a time.
*/
export function showContextMenu(items: readonly MenuItem[], x: number, y: number, onClose?: () => void): void {
    openMenu?.close();
    const buttons: HTMLButtonElement[] = [];
    const menu = h("div", { className: "context-menu card", attrs: { role: "menu" } });
    for (const item of items) {
        if (item === "separator") {
            menu.append(h("div", { className: "context-menu-separator", attrs: { role: "separator" } }));
            continue;
        }
        const button = h(
            "button",
            { className: `context-menu-item${item.danger === true ? " danger" : ""}`, attrs: { type: "button", role: "menuitem" } },
            item.icon === undefined ? h("span", { className: "context-menu-icon" }) : icon(item.icon, "icon context-menu-icon"),
            h("span", { className: "context-menu-label", text: item.label }),
            item.shortcut === undefined ? null : h("span", { className: "context-menu-shortcut", text: item.shortcut }),
        );
        button.disabled = item.disabled === true;
        button.addEventListener("click", () => {
            close();
            item.run();
        });
        buttons.push(button);
        menu.append(button);
    }

    const enabled = (): HTMLButtonElement[] => buttons.filter((button) => !button.disabled);
    const moveFocus = (delta: number): void => {
        const candidates = enabled();
        if (candidates.length === 0) {
            return;
        }
        const current = candidates.indexOf(document.activeElement as HTMLButtonElement);
        const next = current < 0 ? (delta > 0 ? 0 : candidates.length - 1) : (current + delta + candidates.length) % candidates.length;
        candidates[next]?.focus();
    };
    menu.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            moveFocus(event.key === "ArrowDown" ? 1 : -1);
        } else if (event.key === "Escape" || event.key === "Tab") {
            close();
        } else {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
    });

    const dismissOutside = (event: Event): void => {
        if (!(event.target instanceof Node) || !menu.contains(event.target)) {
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
        menu.remove();
        onClose?.();
    };
    const handle = { close };
    openMenu = handle;

    document.body.append(menu);
    // Kept inside the window: the menu opens up or left when there is no room below or right.
    const bounds = menu.getBoundingClientRect();
    const left = Math.max(VIEWPORT_MARGIN_PX, Math.min(x, window.innerWidth - bounds.width - VIEWPORT_MARGIN_PX));
    const top = y + bounds.height + VIEWPORT_MARGIN_PX > window.innerHeight ? Math.max(VIEWPORT_MARGIN_PX, y - bounds.height) : y;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;

    document.addEventListener("pointerdown", dismissOutside, true);
    window.addEventListener("blur", dismiss);
    window.addEventListener("resize", dismiss);
    document.addEventListener("scroll", dismiss, true);
    enabled()[0]?.focus();
}
