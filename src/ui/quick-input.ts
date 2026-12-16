import type { Disposable } from "../core/emitter";
import { backStack } from "./back-stack";
import { h } from "./dom";
import { highlightText } from "./highlight";

export interface QuickItem {
    label: string;
    // Indices into label that matched the query, shown highlighted.
    highlights?: readonly number[];
    description?: string;
    // Right-aligned hint such as a keyboard shortcut.
    hint?: string;
    icon?: Element;
    run(): void | Promise<void>;
}

export interface QuickResult {
    items: QuickItem[];
    // Shown instead of the list when there are no items.
    emptyMessage: string;
}

// Turns the full input text into items; called on every keystroke.
export type QuickProvider = (value: string) => QuickResult | Promise<QuickResult>;

export interface QuickInputOptions {
    value: string;
    placeholder: string;
    provider: QuickProvider;
}

const MAX_RENDERED_ITEMS = 200;
const PAGE_SIZE = 10;

/*
    The overlay behind Quick Open, the command palette, Go to Line, Go to Symbol and every
    picker. It knows nothing about files or commands; a provider supplies the items.
*/
export class QuickInput {
    private readonly input = h("input", { className: "quick-input-field", attrs: { type: "text", spellcheck: "false", autocomplete: "off", "aria-label": "Quick input" } });
    private readonly list = h("div", { className: "quick-input-list", attrs: { role: "listbox" } });
    private readonly element: HTMLElement;
    private readonly backdrop: HTMLElement;
    private provider: QuickProvider | null = null;
    private items: QuickItem[] = [];
    private selected = 0;
    private requestId = 0;
    private returnFocus: HTMLElement | null = null;
    private back: Disposable | null = null;

    constructor(
        parent: HTMLElement,
        private readonly reportError: (error: unknown) => void,
    ) {
        this.element = h("div", { className: "quick-input card", attrs: { role: "dialog", "aria-modal": "true" } }, this.input, this.list);
        this.backdrop = h("div", { className: "quick-input-backdrop", attrs: { hidden: "" } }, this.element);
        parent.append(this.backdrop);
        this.backdrop.addEventListener("mousedown", (event) => {
            if (event.target === this.backdrop) {
                this.close();
            }
        });
        this.input.addEventListener("input", () => void this.refresh());
        this.input.addEventListener("keydown", (event) => this.handleKey(event));
    }

    get isOpen(): boolean {
        return !this.backdrop.hidden;
    }

    show(options: QuickInputOptions): void {
        if (!this.isOpen) {
            this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }
        this.provider = options.provider;
        this.input.placeholder = options.placeholder;
        this.input.value = options.value;
        this.backdrop.hidden = false;
        this.back ??= backStack.push(() => this.close());
        this.input.focus();
        // Keep a typed prefix such as ">" but place the caret after it.
        this.input.setSelectionRange(options.value.length, options.value.length);
        void this.refresh();
    }

    close(restoreFocus = true): void {
        if (!this.isOpen) {
            return;
        }
        this.backdrop.hidden = true;
        this.back?.dispose();
        this.back = null;
        this.provider = null;
        this.requestId++;
        if (restoreFocus) {
            // Without preventScroll the browser scrolls the editor back to the top of the file.
            this.returnFocus?.focus({ preventScroll: true });
        }
        this.returnFocus = null;
    }

    private async refresh(): Promise<void> {
        const provider = this.provider;
        if (provider === null) {
            return;
        }
        const request = ++this.requestId;
        let result: QuickResult;
        try {
            result = await provider(this.input.value);
        } catch (error: unknown) {
            result = { items: [], emptyMessage: error instanceof Error ? error.message : String(error) };
        }
        if (request !== this.requestId) {
            return;
        }
        this.items = result.items.slice(0, MAX_RENDERED_ITEMS);
        this.selected = 0;
        this.render(result.emptyMessage);
    }

    private render(emptyMessage: string): void {
        if (this.items.length === 0) {
            this.list.replaceChildren(h("div", { className: "quick-input-empty", text: emptyMessage }));
            return;
        }
        this.list.replaceChildren(...this.items.map((item, index) => this.renderItem(item, index)));
        this.updateSelection();
    }

    private renderItem(item: QuickItem, index: number): HTMLElement {
        const row = h(
            "div",
            { className: "quick-input-item", attrs: { role: "option" } },
            item.icon ?? null,
            h("span", { className: "quick-input-label" }, ...highlightText(item.label, item.highlights ?? [])),
            item.description === undefined ? null : h("span", { className: "quick-input-description", text: item.description }),
            item.hint === undefined ? null : h("span", { className: "quick-input-hint" }, ...item.hint.split("+").map((key) => h("kbd", { text: key }))),
        );
        row.addEventListener("mousemove", () => {
            if (this.selected !== index) {
                this.selected = index;
                this.updateSelection();
            }
        });
        row.addEventListener("mousedown", (event) => event.preventDefault());
        row.addEventListener("click", () => this.accept(index));
        return row;
    }

    private updateSelection(): void {
        const rows = this.list.children;
        for (let index = 0; index < rows.length; index++) {
            const row = rows[index];
            const isSelected = index === this.selected;
            row?.classList.toggle("selected", isSelected);
            row?.setAttribute("aria-selected", String(isSelected));
            if (isSelected) {
                row?.scrollIntoView({ block: "nearest" });
            }
        }
    }

    private handleKey(event: KeyboardEvent): void {
        const moves: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: PAGE_SIZE, PageUp: -PAGE_SIZE };
        const move = moves[event.key];
        if (move !== undefined) {
            event.preventDefault();
            if (this.items.length > 0) {
                this.selected = Math.min(this.items.length - 1, Math.max(0, this.selected + move));
                this.updateSelection();
            }
        } else if (event.key === "Enter") {
            event.preventDefault();
            this.accept(this.selected);
        } else if (event.key === "Escape") {
            event.preventDefault();
            this.close();
        } else {
            return;
        }
        // Keys the palette handled must not reach the workbench shortcuts.
        event.stopPropagation();
    }

    private accept(index: number): void {
        const item = this.items[index];
        if (item === undefined) {
            return;
        }
        this.close();
        void Promise.resolve()
            .then(() => item.run())
            .catch((error: unknown) => this.reportError(error));
    }
}
