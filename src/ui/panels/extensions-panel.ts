import { DisposableStore } from "../../core/emitter";
import type { ExtensionContributions } from "../../extensions/contributions";
import type { ExtensionService, ExtensionSummary } from "../../extensions/extension-service";
import { h, iconButton } from "../dom";
import { icon } from "../icons";
import { showChoice } from "../modal";

export interface ExtensionsDependencies {
    extensions: ExtensionService;
    reportError(message: string, error: unknown): void;
    notify(message: string): void;
}

// Matches the archive limit enforced by the Rust installer; checked here for a clearer message.
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;

const CONTRIBUTION_LABELS: ReadonlyArray<readonly [keyof ExtensionContributions, string, string]> = [
    ["languages", "language", "languages"],
    ["grammars", "grammar", "grammars"],
    ["themes", "color theme", "color themes"],
    ["iconThemes", "icon theme", "icon themes"],
    ["snippets", "snippet file", "snippet files"],
    ["commands", "command", "commands"],
];

/*
    Installed and built-in extensions. Extensions are made by the user and installed from a
    .zip file or a folder on this device; Syntext never downloads anything.
*/
export class ExtensionsPanel {
    readonly title = "Extensions";
    readonly actions: readonly HTMLElement[] = [];
    readonly element: HTMLElement;
    private readonly list = h("div", { className: "extensions-list" });
    private readonly fileInput = h("input", { attrs: { type: "file", accept: ".zip,application/zip", hidden: "" } });
    private readonly disposables = new DisposableStore();
    private builtinsExpanded = false;
    private busy = false;

    constructor(private readonly deps: ExtensionsDependencies) {
        const actions = h(
            "div",
            { className: "panel-toolbar extensions-actions" },
            this.actionButton("package", "Install .zip", () => this.fileInput.click()),
            deps.extensions.canInstallFolder ? this.actionButton("folder", "Install Folder", () => void this.installFolder()) : null,
        );
        this.element = h(
            "div",
            { className: "extensions-panel panel-body" },
            actions,
            h("p", { className: "panel-note", text: "Extensions you build add languages, grammars, themes, icons, snippets and commands. Each one is a folder or .zip with an extension.json." }),
            this.list,
            this.fileInput,
        );
        this.fileInput.addEventListener("change", () => void this.installSelectedZip());
        this.disposables.add(deps.extensions.onDidChange.on(() => this.render()));
        this.render();
    }

    // The first install button takes the keyboard, since the list itself is not focusable.
    focus(): void {
        this.element.querySelector<HTMLButtonElement>(".extensions-actions button")?.focus();
    }

    dispose(): void {
        this.disposables.dispose();
    }

    private actionButton(iconName: "package" | "folder", label: string, onClick: () => void): HTMLButtonElement {
        const button = h("button", { className: "chip-button", attrs: { type: "button" } }, icon(iconName), h("span", { text: label }));
        button.addEventListener("click", onClick);
        return button;
    }

    private render(): void {
        const summaries = this.deps.extensions.summaries();
        const installed = summaries.filter((summary) => !summary.builtin);
        const builtins = summaries.filter((summary) => summary.builtin);
        const errors = this.deps.extensions.errors.map((error) => h("div", { className: "extension-error" }, icon("close", "icon"), h("span", { text: `${error.extensionId}: ${error.message}` })));

        const builtinHeader = h(
            "button",
            { className: "section-header", attrs: { type: "button", "aria-expanded": String(this.builtinsExpanded) } },
            icon(this.builtinsExpanded ? "chevronDown" : "chevronRight", "icon twisty"),
            h("span", { text: "Built-in" }),
            h("span", { className: "count-badge", text: String(builtins.length) }),
        );
        builtinHeader.addEventListener("click", () => {
            this.builtinsExpanded = !this.builtinsExpanded;
            this.render();
        });

        this.list.replaceChildren(
            ...errors,
            h("div", { className: "section-header static" }, h("span", { text: "Installed" }), h("span", { className: "count-badge", text: String(installed.length) })),
            ...(installed.length > 0 ? installed.map((summary) => this.renderExtension(summary)) : [h("div", { className: "panel-empty", text: "No extensions installed yet" })]),
            builtinHeader,
            ...(this.builtinsExpanded ? builtins.map((summary) => this.renderExtension(summary)) : []),
        );
    }

    private renderExtension(summary: ExtensionSummary): HTMLElement {
        const { manifest } = summary;
        const chips = CONTRIBUTION_LABELS.flatMap(([key, singular, plural]) => {
            const count = manifest.contributes[key].length;
            return count === 0 ? [] : [h("span", { className: "chip", text: `${count} ${count === 1 ? singular : plural}` })];
        });
        const card = h(
            "div",
            { className: `extension-card${summary.enabled ? "" : " disabled"}` },
            h("div", { className: "extension-icon" }, icon("package")),
            h(
                "div",
                { className: "extension-info" },
                h("div", { className: "extension-title" }, h("span", { className: "extension-name", text: manifest.displayName }), h("span", { className: "extension-version", text: `v${manifest.version}` })),
                h("div", { className: "extension-id", text: manifest.id }),
                manifest.description.length > 0 ? h("div", { className: "extension-description", text: manifest.description }) : null,
                chips.length > 0 ? h("div", { className: "chip-list" }, ...chips) : null,
            ),
        );
        if (!summary.builtin) {
            card.append(
                h(
                    "div",
                    { className: "extension-actions" },
                    this.enableSwitch(summary),
                    iconButton({ icon: icon("trash"), label: `Uninstall ${manifest.displayName}`, onClick: () => void this.uninstall(summary) }),
                ),
            );
        }
        return card;
    }

    private enableSwitch(summary: ExtensionSummary): HTMLElement {
        const label = summary.enabled ? "Disable" : "Enable";
        const toggle = h("button", { className: `switch${summary.enabled ? " on" : ""}`, title: label, attrs: { type: "button", role: "switch", "aria-checked": String(summary.enabled), "aria-label": `${label} ${summary.manifest.displayName}` } }, h("span", { className: "switch-knob" }));
        toggle.addEventListener("click", () => this.deps.extensions.setEnabled(summary.manifest.id, !summary.enabled));
        return toggle;
    }

    private async installSelectedZip(): Promise<void> {
        const file = this.fileInput.files?.[0];
        this.fileInput.value = "";
        if (file === undefined) {
            return;
        }
        if (file.size > MAX_ARCHIVE_BYTES) {
            this.deps.reportError(`Could not install ${file.name}`, new Error("The archive is larger than 50 MB."));
            return;
        }
        await this.install(file.name, async () => this.deps.extensions.installZip(new Uint8Array(await file.arrayBuffer())));
    }

    private async installFolder(): Promise<void> {
        const folder = await this.deps.extensions.pickExtensionFolder().catch((error: unknown) => {
            this.deps.reportError("Could not open the folder picker", error);
            return null;
        });
        if (folder !== null) {
            await this.install(folder, () => this.deps.extensions.installFolder(folder));
        }
    }

    private async install(source: string, run: () => Promise<{ displayName: string; version: string }>): Promise<void> {
        if (this.busy) {
            return;
        }
        this.busy = true;
        try {
            const manifest = await run();
            this.deps.notify(`Installed ${manifest.displayName} ${manifest.version}.`);
        } catch (error: unknown) {
            this.deps.reportError(`Could not install ${source}`, error);
        } finally {
            this.busy = false;
        }
    }

    private async uninstall(summary: ExtensionSummary): Promise<void> {
        const confirmed = await showChoice(
            "Uninstall Extension",
            `Remove ${summary.manifest.displayName} from Syntext? Its files are deleted from the app's extension folder.`,
            [
                { label: "Cancel", value: false },
                { label: "Uninstall", value: true, kind: "danger" },
            ],
            false,
        );
        if (!confirmed) {
            return;
        }
        try {
            await this.deps.extensions.uninstall(summary.manifest.id);
            this.deps.notify(`Uninstalled ${summary.manifest.displayName}.`);
        } catch (error: unknown) {
            this.deps.reportError(`Could not uninstall ${summary.manifest.displayName}`, error);
        }
    }
}
