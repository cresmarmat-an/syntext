import { Emitter } from "../core/emitter";

export type OutputKind = "info" | "warning" | "error";

export interface OutputEntry {
    readonly id: number;
    readonly kind: OutputKind;
    readonly message: string;
    // Milliseconds since 1970, when the message was logged.
    readonly time: number;
}

// Old messages are dropped first, so a noisy extension cannot grow the log without end.
export const MAX_OUTPUT_ENTRIES = 500;

/*
    Every message Syntext shows as a notification, kept for this session so a message that
    disappeared before it was read can still be found in the Output panel. Warnings and errors
    that arrive while the panel is closed count as unseen until it is opened.
*/
export class OutputLog {
    readonly onDidChange = new Emitter<void>();
    private items: OutputEntry[] = [];
    private nextId = 1;
    private unseen = 0;

    constructor(private readonly now: () => number = Date.now) {}

    get entries(): readonly OutputEntry[] {
        return this.items;
    }

    // Warnings and errors logged since the log was last marked as seen.
    get unseenProblems(): number {
        return this.unseen;
    }

    append(message: string, kind: OutputKind): void {
        const text = message.trim();
        if (text === "") {
            return;
        }
        this.items.push({ id: this.nextId++, kind, message: text, time: this.now() });
        if (this.items.length > MAX_OUTPUT_ENTRIES) {
            this.items = this.items.slice(this.items.length - MAX_OUTPUT_ENTRIES);
        }
        if (kind !== "info") {
            this.unseen++;
        }
        this.onDidChange.emit();
    }

    markSeen(): void {
        if (this.unseen === 0) {
            return;
        }
        this.unseen = 0;
        this.onDidChange.emit();
    }

    clear(): void {
        this.items = [];
        this.unseen = 0;
        this.onDidChange.emit();
    }
}
