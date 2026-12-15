import type { CommandRegistry } from "../app/command-registry";
import { DisposableStore } from "../core/emitter";
import type { SideViewId } from "../shell/shell";
import { h } from "./dom";
import { icon, type IconName } from "./icons";

export interface ActivityItem {
    view: SideViewId;
    icon: IconName;
    label: string;
    // The command whose shortcut the tooltip names.
    command: string;
}

export interface ActivityBarDependencies {
    items: readonly ActivityItem[];
    commands: CommandRegistry;
    onDidPick(view: SideViewId): void;
}

/*
    The narrow strip of view icons at the window's edge. Picking the view that is already open
    closes the side bar, so one click hides and shows it. Settings sits at the bottom.
*/
export class ActivityBar {
    readonly element: HTMLElement;
    private readonly buttons = new Map<SideViewId, { button: HTMLButtonElement; item: ActivityItem }>();
    private readonly settingsButton: HTMLButtonElement;
    private readonly disposables = new DisposableStore();

    constructor(private readonly deps: ActivityBarDependencies) {
        const top = h("div", { className: "activity-section", attrs: { role: "tablist", "aria-orientation": "vertical" } });
        for (const item of deps.items) {
            const button = h("button", { className: "activity-item", attrs: { type: "button", role: "tab" } }, icon(item.icon));
            button.addEventListener("click", () => deps.onDidPick(item.view));
            this.buttons.set(item.view, { button, item });
            top.append(button);
        }
        this.settingsButton = h("button", { className: "activity-item", attrs: { type: "button" } }, icon("settings"));
        this.settingsButton.addEventListener("click", () => deps.commands.execute("preferences.openSettings"));
        this.element = h("nav", { className: "activity-bar", attrs: { "aria-label": "Views" } }, top, h("div", { className: "activity-section bottom" }, this.settingsButton));
        this.updateTooltips();
        this.disposables.add(deps.commands.onDidChange.on(() => this.updateTooltips()));
    }

    // Marks the view on screen, or none while the side bar is closed.
    setActive(view: SideViewId | null): void {
        for (const [id, { button }] of this.buttons) {
            const active = id === view;
            button.classList.toggle("active", active);
            button.setAttribute("aria-selected", String(active));
        }
    }

    dispose(): void {
        this.disposables.dispose();
    }

    private updateTooltips(): void {
        for (const { button, item } of this.buttons.values()) {
            setLabel(button, item.label, this.deps.commands.shortcutFor(item.command));
        }
        setLabel(this.settingsButton, "Settings", this.deps.commands.shortcutFor("preferences.openSettings"));
    }
}

function setLabel(button: HTMLButtonElement, label: string, shortcut: string | null): void {
    const text = shortcut === null ? label : `${label} (${shortcut})`;
    button.title = text;
    button.setAttribute("aria-label", text);
}
