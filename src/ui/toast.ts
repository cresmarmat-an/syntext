import { h } from "./dom";

export type ToastKind = "info" | "warning" | "error";

export interface ToastAction {
    label: string;
    primary?: boolean;
    run(): void;
}

const TOAST_DURATION_MS: Readonly<Record<ToastKind, number>> = { info: 3_500, warning: 6_000, error: 8_000 };
const MAX_VISIBLE_TOASTS = 4;

// Short notifications in the corner; errors stay longer.
export class Toasts {
    private readonly container = h("div", { className: "toasts", attrs: { role: "status", "aria-live": "polite" } });

    constructor(parent: HTMLElement) {
        parent.append(this.container);
    }

    show(message: string, kind: ToastKind = "info"): void {
        const toast = h("div", { className: `toast card ${kind}`, text: message });
        toast.addEventListener("click", () => toast.remove());
        this.container.append(toast);
        while (this.container.childElementCount > MAX_VISIBLE_TOASTS) {
            this.container.firstElementChild?.remove();
        }
        setTimeout(() => toast.remove(), TOAST_DURATION_MS[kind]);
    }

    /*
        A notification with buttons that stays until one is pressed or it is closed, for offers
        that should not interrupt typing the way a dialog does.
    */
    showActions(message: string, actions: readonly ToastAction[]): void {
        const toast = h("div", { className: "toast card info has-actions", attrs: { role: "alert" } });
        const close = h("button", { className: "toast-close", text: "\u00d7", title: "Close", attrs: { type: "button", "aria-label": "Close" } });
        close.addEventListener("click", () => toast.remove());
        const buttons = actions.map((action) => {
            const button = h("button", { className: `modal-button ${action.primary === true ? "primary" : "default"}`, text: action.label, attrs: { type: "button" } });
            button.addEventListener("click", () => {
                toast.remove();
                action.run();
            });
            return button;
        });
        toast.append(h("div", { className: "toast-message", text: message }), close, h("div", { className: "toast-actions" }, ...buttons));
        this.container.append(toast);
        while (this.container.childElementCount > MAX_VISIBLE_TOASTS) {
            this.container.firstElementChild?.remove();
        }
    }
}
