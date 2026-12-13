import { Emitter } from "../core/emitter";
import { h } from "./dom";
import { icon, type IconName } from "./icons";

export interface TabSpec<K extends string> {
    id: K;
    label: string;
    icon: IconName;
}

// The small pill tabs inside a panel card (Explorer / Search / Outline, terminal sessions).
export class TabRow<K extends string> {
    readonly element = h("div", { className: "tab-row", attrs: { role: "tablist" } });
    readonly onDidSelect = new Emitter<K>();
    // Fires only for the user's own clicks, after the selection has changed.
    readonly onDidClick = new Emitter<K>();
    private readonly buttons = new Map<K, HTMLButtonElement>();
    private current: K;

    constructor(tabs: ReadonlyArray<TabSpec<K>>, initial: K) {
        this.current = initial;
        for (const tab of tabs) {
            const button = h("button", { className: "tab-pill", attrs: { type: "button", role: "tab" } }, icon(tab.icon), h("span", { text: tab.label }));
            button.addEventListener("click", () => {
                this.select(tab.id);
                this.onDidClick.emit(tab.id);
            });
            this.buttons.set(tab.id, button);
            this.element.append(button);
        }
        this.update();
    }

    get selected(): K {
        return this.current;
    }

    select(id: K): void {
        if (!this.buttons.has(id)) {
            return;
        }
        const changed = id !== this.current;
        this.current = id;
        this.update();
        if (changed) {
            this.onDidSelect.emit(id);
        }
    }

    private update(): void {
        for (const [id, button] of this.buttons) {
            const isSelected = id === this.current;
            button.classList.toggle("selected", isSelected);
            button.setAttribute("aria-selected", String(isSelected));
        }
    }
}
