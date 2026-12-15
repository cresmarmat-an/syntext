import type { OutputEntry, OutputLog } from "../../app/output-log";
import { DisposableStore } from "../../core/emitter";
import { h, iconButton } from "../dom";
import { icon, type IconName } from "../icons";

const KIND_ICON: Readonly<Record<OutputEntry["kind"], IconName>> = {
    info: "info",
    warning: "warning",
    error: "error",
};

// A list that is scrolled this close to its end keeps following new messages.
const FOLLOW_THRESHOLD_PX = 24;

// The Output panel: every notification of this session with its time, newest at the bottom.
export class OutputView {
    readonly title = "Output";
    readonly element: HTMLElement;
    readonly actions: readonly HTMLElement[];
    private readonly list = h("div", { className: "output-list", attrs: { role: "log", tabindex: "0", "aria-label": "Output" } });
    private readonly disposables = new DisposableStore();
    private visible = false;
    private rendered = 0;

    constructor(private readonly log: OutputLog) {
        this.actions = [iconButton({ icon: icon("trash"), label: "Clear Output", onClick: () => log.clear() })];
        this.element = h("div", { className: "output-view panel-body" }, this.list);
        this.disposables.add(log.onDidChange.on(() => this.render()));
        this.render();
    }

    setVisible(visible: boolean): void {
        this.visible = visible;
        if (visible) {
            this.log.markSeen();
            this.scrollToEnd();
        }
    }

    focus(): void {
        this.list.focus({ preventScroll: true });
    }

    dispose(): void {
        this.disposables.dispose();
    }

    private render(): void {
        const entries = this.log.entries;
        const following = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight <= FOLLOW_THRESHOLD_PX;
        // Appending only the new rows keeps a long log cheap; a clear or a trim redraws it all.
        const first = entries[0]?.id ?? 0;
        const firstRendered = Number(this.list.firstElementChild?.getAttribute("data-id") ?? first);
        if (entries.length < this.rendered || firstRendered !== first || this.list.querySelector(".panel-empty") !== null) {
            this.list.replaceChildren();
            this.rendered = 0;
        }
        for (const entry of entries.slice(this.rendered)) {
            this.list.append(renderEntry(entry));
        }
        this.rendered = entries.length;
        if (entries.length === 0) {
            this.list.replaceChildren(h("div", { className: "panel-empty", text: "Messages from Syntext and its extensions appear here." }));
        }
        if (this.visible) {
            this.log.markSeen();
            if (following) {
                this.scrollToEnd();
            }
        }
    }

    private scrollToEnd(): void {
        this.list.scrollTop = this.list.scrollHeight;
    }
}

function renderEntry(entry: OutputEntry): HTMLElement {
    return h(
        "div",
        { className: `output-entry ${entry.kind}`, dataset: { id: String(entry.id) } },
        h("span", { className: "output-time", text: formatTime(entry.time) }),
        icon(KIND_ICON[entry.kind], "icon output-kind"),
        h("span", { className: "output-message", text: entry.message }),
    );
}

export function formatTime(time: number): string {
    const date = new Date(time);
    const pad = (value: number): string => String(value).padStart(2, "0");
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
