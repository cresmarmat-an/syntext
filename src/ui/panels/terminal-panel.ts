import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import type { TerminalBackend, TerminalEvent } from "../../platform/backend";
import { h, iconButton } from "../dom";
import { icon } from "../icons";

export interface TerminalDependencies {
    backend: TerminalBackend;
    // Folder new shells start in.
    workingDirectory(): string | null;
    reportError(message: string, error: unknown): void;
    // Keys that belong to the app (palette, panel toggles) rather than to the shell.
    isAppShortcut(event: KeyboardEvent): boolean;
}

const TERMINAL_FONT_SIZE = 12.5;
const SCROLLBACK_LINES = 5_000;
// How many frames focus waits for the dock to show a hidden terminal card.
const FOCUS_RETRY_FRAMES = 10;

// One shell: an xterm.js view connected to a pseudo terminal in the Rust backend.
class TerminalSession {
    readonly element = h("div", { className: "terminal-surface" });
    readonly tab: HTMLElement;
    private readonly terminal: Terminal;
    private readonly fitAddon = new FitAddon();
    private processId: number | null = null;
    private exited = false;
    private disposed = false;

    constructor(
        readonly label: string,
        private readonly deps: TerminalDependencies,
        onSelect: () => void,
        onClose: () => void,
    ) {
        this.terminal = new Terminal({
            fontFamily: cssVariable("--font-mono"),
            fontSize: TERMINAL_FONT_SIZE,
            cursorBlink: true,
            scrollback: SCROLLBACK_LINES,
            theme: terminalTheme(),
        });
        this.terminal.loadAddon(this.fitAddon);
        // Returning false leaves the key to the window, where the command registry handles it.
        this.terminal.attachCustomKeyEventHandler((event) => event.type !== "keydown" || !deps.isAppShortcut(event));
        this.terminal.onData((data) => {
            if (this.processId !== null && !this.exited) {
                void deps.backend.write(this.processId, data).catch((error: unknown) => deps.reportError("Terminal input failed", error));
            }
        });
        this.terminal.onResize(({ cols, rows }) => {
            if (this.processId !== null && !this.exited) {
                void deps.backend.resize(this.processId, cols, rows).catch(() => undefined);
            }
        });
        const close = h("button", { className: "tab-pill-close", title: "Kill Terminal", attrs: { type: "button", "aria-label": `Kill terminal ${label}` } }, icon("close"));
        close.addEventListener("click", (event) => {
            event.stopPropagation();
            onClose();
        });
        this.tab = h("div", { className: "tab-pill terminal-tab", attrs: { role: "tab", tabindex: "0" } }, icon("terminal"), h("span", { text: label }), close);
        this.tab.addEventListener("click", onSelect);
    }

    async start(): Promise<void> {
        this.terminal.open(this.element);
        this.fit();
        try {
            this.processId = await this.deps.backend.spawn(this.deps.workingDirectory(), this.terminal.cols, this.terminal.rows, (event) => this.handleEvent(event));
            if (this.disposed) {
                await this.deps.backend.kill(this.processId);
            }
        } catch (error: unknown) {
            this.exited = true;
            this.terminal.write(`\r\n\x1b[31mCould not start a shell: ${error instanceof Error ? error.message : String(error)}\x1b[0m\r\n`);
        }
    }

    fit(): void {
        if (this.element.clientWidth > 0 && this.element.clientHeight > 0) {
            this.fitAddon.fit();
        }
    }

    focus(): void {
        this.terminal.focus();
    }

    setTheme(theme: ITheme): void {
        this.terminal.options.theme = theme;
    }

    dispose(): void {
        this.disposed = true;
        if (this.processId !== null && !this.exited) {
            void this.deps.backend.kill(this.processId).catch(() => undefined);
        }
        this.terminal.dispose();
    }

    private handleEvent(event: TerminalEvent): void {
        if (event.kind === "data") {
            this.terminal.write(event.data);
            return;
        }
        this.exited = true;
        this.tab.classList.add("exited");
        this.terminal.write(`\r\n\x1b[2m[Process exited${event.code === null ? "" : ` with code ${event.code}`}]\x1b[0m\r\n`);
    }
}

/*
    The Terminal card: numbered shells as tabs. Shells keep running while the card is hidden
    and are killed when their tab is closed.
*/
export class TerminalPanel {
    readonly element: HTMLElement;
    private readonly tabStrip = h("div", { className: "tab-row", attrs: { role: "tablist" } });
    private readonly surfaces = h("div", { className: "terminal-surfaces" });
    private readonly sessions: TerminalSession[] = [];
    private active: TerminalSession | null = null;
    private nextNumber = 1;
    private readonly resizeObserver: ResizeObserver;
    private startWhenVisible = false;
    // Set when focus is asked for before the shell is on screen, as when the card is first shown.
    private focusWhenReady = false;

    constructor(private readonly deps: TerminalDependencies) {
        const addButton = iconButton({ icon: icon("plus"), label: "New Terminal", onClick: () => void this.createSession() });
        this.element = h("div", { className: "terminal-panel panel-body" }, h("div", { className: "tab-row-bar" }, this.tabStrip, addButton), this.surfaces);
        this.resizeObserver = new ResizeObserver(() => {
            if (this.startWhenVisible && this.surfaces.clientWidth > 0) {
                this.startWhenVisible = false;
                void this.createSession(false);
                return;
            }
            this.active?.fit();
            this.takePendingFocus();
        });
        this.resizeObserver.observe(this.surfaces);
    }

    // Called when the card becomes visible; starts the first shell on first use.
    onShow(): void {
        if (this.sessions.length > 0) {
            this.active?.fit();
            this.takePendingFocus();
            return;
        }
        /*
            The dock is built while the welcome card hides it. Waiting until it is on screen
            starts the first shell in the folder the user opened, at its real size.
        */
        if (this.surfaces.clientWidth === 0) {
            this.startWhenVisible = true;
            return;
        }
        void this.createSession(false);
    }

    focus(): void {
        this.focusWhenReady = true;
        this.takePendingFocus();
    }

    /*
        The first shell starts by itself when the card appears and leaves focus where it is,
        so the editor keeps the keyboard; a shell the user adds takes focus.
    */
    async createSession(focus = true): Promise<void> {
        const takeFocus = focus || this.focusWhenReady;
        this.focusWhenReady = false;
        const label = String(this.nextNumber++);
        const session: TerminalSession = new TerminalSession(
            label,
            this.deps,
            () => this.activate(session),
            () => this.closeSession(session),
        );
        this.sessions.push(session);
        this.tabStrip.append(session.tab);
        this.surfaces.append(session.element);
        this.activate(session, takeFocus);
        await session.start();
        if (takeFocus) {
            session.focus();
        }
    }

    refreshTheme(): void {
        const theme = terminalTheme();
        for (const session of this.sessions) {
            session.setTheme(theme);
        }
    }

    dispose(): void {
        this.resizeObserver.disconnect();
        for (const session of this.sessions) {
            session.dispose();
        }
        this.sessions.length = 0;
    }

    /*
        The dock shows a card a frame after adding it, and a hidden shell cannot take the
        keyboard, so focus is retried each frame until the shell is on screen.
    */
    private isOnScreen(): boolean {
        return this.surfaces.isConnected && this.surfaces.clientWidth > 0 && getComputedStyle(this.surfaces).visibility !== "hidden";
    }

    private takePendingFocus(framesLeft = FOCUS_RETRY_FRAMES): void {
        if (!this.focusWhenReady || this.active === null) {
            return;
        }
        if (this.isOnScreen()) {
            this.focusWhenReady = false;
            this.active.focus();
            return;
        }
        if (framesLeft > 0) {
            requestAnimationFrame(() => this.takePendingFocus(framesLeft - 1));
        }
    }

    private activate(session: TerminalSession, focus = true): void {
        this.active = session;
        for (const candidate of this.sessions) {
            const isActive = candidate === session;
            candidate.element.hidden = !isActive;
            candidate.tab.classList.toggle("selected", isActive);
            candidate.tab.setAttribute("aria-selected", String(isActive));
        }
        session.fit();
        if (focus) {
            session.focus();
        }
    }

    private closeSession(session: TerminalSession): void {
        const index = this.sessions.indexOf(session);
        if (index < 0) {
            return;
        }
        this.sessions.splice(index, 1);
        session.dispose();
        session.tab.remove();
        session.element.remove();
        const next = this.sessions[Math.min(index, this.sessions.length - 1)];
        if (next !== undefined) {
            this.activate(next);
        } else {
            this.active = null;
        }
    }
}

function cssVariable(name: string): string {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Terminal colors follow the workbench stylesheet so they change with the theme.
function terminalTheme(): ITheme {
    return {
        background: cssVariable("--bg-1"),
        foreground: cssVariable("--text-0"),
        cursor: cssVariable("--accent"),
        cursorAccent: cssVariable("--bg-1"),
        selectionBackground: cssVariable("--selection"),
    };
}
