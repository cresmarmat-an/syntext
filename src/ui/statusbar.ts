import type { EditorView } from "@codemirror/view";
import { DisposableStore } from "../core/emitter";
import { basename } from "../core/paths";
import { utf8ByteLength } from "../core/text-size";
import type { CommandRegistry } from "../app/command-registry";
import type { OutputLog } from "../app/output-log";
import type { Settings } from "../app/settings";
import type { EditorArea } from "../editor/editor-area";
import type { ExtensionService } from "../extensions/extension-service";
import type { DocumentSession } from "../workspace/document-session";
import type { WorkspaceService } from "../workspace/workspace-service";
import { formatBytes, h } from "./dom";
import { icon } from "./icons";

export interface StatusbarDependencies {
    editors: EditorArea;
    workspace: WorkspaceService;
    extensions: ExtensionService;
    commands: CommandRegistry;
    settings: Settings;
    // Messages shown so far; the bar counts warnings and errors nobody has looked at yet.
    output: OutputLog;
    // Phones show a shorter bar: position, language and save state only.
    compact: boolean;
}

// Counting bytes walks the whole document, so it waits until typing pauses.
const SIZE_UPDATE_DELAY_MS = 250;

// The thin bar under the editor: folder, cursor position, file size, language and save state.
export class Statusbar {
    readonly element: HTMLElement;
    private readonly folder = statusButton("folder");
    private readonly position = statusButton();
    private readonly lines = h("span", { className: "status-item" });
    private readonly size = h("span", { className: "status-item" });
    private readonly indent = statusButton();
    private readonly lineEnding = h("span", { className: "status-item" });
    private readonly language = statusButton();
    private readonly saveState = statusButton("save-state");
    private readonly messages = statusButton("messages");
    private readonly disposables = new DisposableStore();
    private sessionListeners = new DisposableStore();
    private sizeTimer: ReturnType<typeof setTimeout> | null = null;
    private session: DocumentSession | null = null;

    constructor(private readonly deps: StatusbarDependencies) {
        this.bindCommand(this.folder, "file.openRecentFolder", "Open Recent Folder");
        this.bindCommand(this.position, "navigate.goToLine", "Go to Line");
        this.bindCommand(this.language, "editor.changeLanguage", "Change Language Mode");
        this.bindCommand(this.saveState, "file.save", "Save");
        this.bindCommand(this.indent, "preferences.indentation", "Change Indentation");
        this.bindCommand(this.messages, "view.showOutput", "Show Output");
        const left = h("div", { className: "status-section" }, deps.compact ? null : this.folder, this.position, deps.compact ? null : this.lines, deps.compact ? null : this.size);
        const right = h("div", { className: "status-section right" }, deps.compact ? null : this.indent, deps.compact ? null : this.lineEnding, this.language, this.saveState, this.messages);
        this.element = h("footer", { className: `statusbar${deps.compact ? " compact" : ""}` }, left, right);

        this.disposables.add(deps.workspace.onDidChangeRoot.on(() => this.renderFolder()));
        this.disposables.add(deps.editors.onDidChangeActiveEditor.on((active) => this.track(active?.session ?? null)));
        this.disposables.add(deps.editors.onDidChangeActiveView.on((view) => this.renderPosition(view)));
        this.disposables.add(
            deps.settings.onDidChange.on((key) => {
                if (key === "tabSize" || key === "insertSpaces") {
                    this.renderIndent();
                }
            }),
        );
        this.disposables.add(deps.output.onDidChange.on(() => this.renderMessages()));
        this.renderFolder();
        this.renderIndent();
        this.renderMessages();
        this.track(deps.editors.activeEditor?.session ?? null);
    }

    dispose(): void {
        this.disposables.dispose();
        this.sessionListeners.dispose();
        this.cancelSizeUpdate();
    }

    // Shortcuts are looked up on hover, since commands register after the bar is built.
    private bindCommand(button: HTMLButtonElement, command: string, label: string): void {
        button.addEventListener("click", () => this.deps.commands.execute(command));
        button.addEventListener("pointerenter", () => {
            const shortcut = this.deps.commands.shortcutFor(command);
            const action = shortcut === null ? label : `${label} (${shortcut})`;
            const detail = button.dataset["detail"];
            button.title = detail === undefined || detail === "" ? action : `${detail}\n${action}`;
        });
    }

    private renderIndent(): void {
        const tabSize = this.deps.settings.get("tabSize");
        this.indent.textContent = this.deps.settings.get("insertSpaces") ? `Spaces: ${tabSize}` : `Tab Size: ${tabSize}`;
    }

    private renderMessages(): void {
        const unseen = this.deps.output.unseenProblems;
        this.messages.replaceChildren(icon("bell"));
        if (unseen > 0) {
            this.messages.append(h("span", { className: "status-count", text: String(unseen) }));
        }
        this.messages.classList.toggle("has-unseen", unseen > 0);
        this.messages.dataset["detail"] = unseen === 0 ? "No new warnings or errors" : `${unseen} new ${unseen === 1 ? "warning or error" : "warnings or errors"}`;
    }

    private renderFolder(): void {
        const root = this.deps.workspace.root;
        this.folder.replaceChildren(icon("folder"), h("span", { text: root === null ? "No folder" : basename(root) }));
        this.folder.dataset["detail"] = root ?? "";
    }

    private track(session: DocumentSession | null): void {
        this.sessionListeners.dispose();
        this.sessionListeners = new DisposableStore();
        this.session = session;
        this.element.classList.toggle("no-editor", session === null);
        if (session === null) {
            this.cancelSizeUpdate();
            return;
        }
        this.sessionListeners.add(session.onDidChangeDirty.on(() => this.renderSaveState()));
        this.sessionListeners.add(session.onDidChangeLanguage.on(() => this.renderLanguage()));
        this.sessionListeners.add(session.onDidChangeContent.on(() => this.scheduleSizeUpdate()));
        this.lineEnding.textContent = session.lineEnding === "\r\n" ? "CRLF" : "LF";
        this.renderLanguage();
        this.renderSaveState();
        this.renderSize();
        const view = this.deps.editors.activeGroup?.view;
        if (view !== undefined) {
            this.renderPosition(view);
        }
    }

    private renderPosition(view: EditorView): void {
        const state = view.state;
        const main = state.selection.main;
        const line = state.doc.lineAt(main.head);
        const ranges = state.selection.ranges;
        const selected = ranges.reduce((total, range) => total + range.to - range.from, 0);
        // With several cursors the count covers all of them, so it says how many there are.
        const cursors = ranges.length > 1 ? `${ranges.length} selections` : "";
        const characters = selected > 0 ? `${selected} selected` : "";
        const detail = [cursors, characters].filter((part) => part.length > 0).join(", ");
        const selection = detail.length > 0 ? ` (${detail})` : "";
        this.position.textContent = `Ln ${line.number}, Col ${main.head - line.from + 1}${selection}`;
        this.lines.textContent = `${state.doc.lines} lines`;
    }

    private renderLanguage(): void {
        if (this.session === null) {
            return;
        }
        const language = this.deps.extensions.languages.getLanguage(this.session.languageId);
        this.language.textContent = language?.displayName ?? this.session.languageId;
    }

    private renderSaveState(): void {
        const dirty = this.session?.isDirty ?? false;
        this.saveState.replaceChildren(icon(dirty ? "circle" : "check"), h("span", { text: dirty ? "Unsaved" : "Saved" }));
        this.saveState.classList.toggle("dirty", dirty);
        // Saving a saved file does nothing, so only an unsaved one reads as clickable.
        this.saveState.disabled = !dirty;
    }

    private scheduleSizeUpdate(): void {
        this.cancelSizeUpdate();
        this.sizeTimer = setTimeout(() => this.renderSize(), SIZE_UPDATE_DELAY_MS);
    }

    private cancelSizeUpdate(): void {
        if (this.sizeTimer !== null) {
            clearTimeout(this.sizeTimer);
            this.sizeTimer = null;
        }
    }

    private renderSize(): void {
        this.sizeTimer = null;
        const session = this.session;
        if (session === null) {
            return;
        }
        // CodeMirror stores lines without their breaks, so add the file's line ending bytes back.
        const textBytes = utf8ByteLength(session.doc.iterLines());
        const breakBytes = (session.doc.lines - 1) * session.lineEnding.length;
        this.size.textContent = formatBytes(textBytes + breakBytes);
    }
}

function statusButton(extraClass = ""): HTMLButtonElement {
    return h("button", { className: `status-item status-button ${extraClass}`.trim(), attrs: { type: "button" } });
}
