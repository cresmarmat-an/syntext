import { h } from "./dom";

export type ToastKind = "info" | "warning" | "error";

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
}
