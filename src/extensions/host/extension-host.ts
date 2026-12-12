import { Emitter } from "../../core/emitter";
import type { ExtensionService } from "../extension-service";
import { errorMessage } from "../extension-service";
import type { ActiveEditorInfo, HostMethod, MainToWorker, WorkerToMain } from "./protocol";
import SandboxWorker from "./sandbox-worker?worker&inline";

// What extension scripts may do to the editor; implemented by the app.
export interface ExtensionHostEditor {
    getActive(): ActiveEditorInfo | null;
    replaceRange(from: number, to: number, text: string): void;
    setSelection(from: number, to: number): void;
    showMessage(extensionId: string, message: string, kind: "info" | "warning" | "error"): void;
}

const ACTIVATION_TIMEOUT_MS = 5_000;
const COMMAND_TIMEOUT_MS = 15_000;
// Largest text an extension may insert in one call.
const MAX_INSERT_LENGTH = 2 * 1024 * 1024;
const MAX_MESSAGE_LENGTH = 500;

interface PendingCommand {
    resolve: () => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

class ExtensionWorker {
    private readonly worker: Worker;
    private nextCommandId = 1;
    private readonly pending = new Map<number, PendingCommand>();
    readonly ready: Promise<void>;

    constructor(
        readonly extensionId: string,
        code: string,
        declaredCommands: string[],
        private readonly editor: ExtensionHostEditor,
        private readonly onCrash: (worker: ExtensionWorker, message: string) => void,
    ) {
        this.worker = new SandboxWorker();
        this.ready = new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`${extensionId} took longer than ${ACTIVATION_TIMEOUT_MS / 1000}s to activate.`)), ACTIVATION_TIMEOUT_MS);
            this.worker.addEventListener("message", (event: MessageEvent<WorkerToMain>) => {
                if (event.data.type === "activated") {
                    clearTimeout(timer);
                    resolve();
                } else if (event.data.type === "activationFailed") {
                    clearTimeout(timer);
                    reject(new Error(`${extensionId} failed to activate: ${event.data.message}`));
                }
            });
        });
        this.worker.addEventListener("message", (event: MessageEvent<WorkerToMain>) => this.handleMessage(event.data));
        this.worker.addEventListener("error", (event) => this.onCrash(this, event.message));
        this.send({ type: "activate", extensionId, code, declaredCommands });
    }

    run(command: string): Promise<void> {
        const requestId = this.nextCommandId++;
        return new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(requestId);
                reject(new Error(`${command} did not finish within ${COMMAND_TIMEOUT_MS / 1000}s; the extension was stopped.`));
                this.onCrash(this, "command timed out");
            }, COMMAND_TIMEOUT_MS);
            this.pending.set(requestId, { resolve, reject, timer });
            this.send({ type: "runCommand", requestId, command });
        });
    }

    terminate(): void {
        this.worker.terminate();
        for (const pending of this.pending.values()) {
            clearTimeout(pending.timer);
            pending.reject(new Error(`${this.extensionId} was stopped.`));
        }
        this.pending.clear();
    }

    private send(message: MainToWorker): void {
        this.worker.postMessage(message);
    }

    private handleMessage(message: WorkerToMain): void {
        switch (message.type) {
            case "commandFinished":
            case "commandFailed": {
                const pending = this.pending.get(message.requestId);
                if (pending === undefined) {
                    return;
                }
                clearTimeout(pending.timer);
                this.pending.delete(message.requestId);
                if (message.type === "commandFinished") {
                    pending.resolve();
                } else {
                    pending.reject(new Error(message.message));
                }
                return;
            }
            case "request":
                this.answer(message.requestId, message.method, message.params);
                return;
            case "log":
                console.info(`[${this.extensionId}]`, message.message);
                return;
            case "activated":
            case "activationFailed":
                return;
        }
    }

    private answer(requestId: number, method: HostMethod, params: unknown): void {
        try {
            this.send({ type: "response", requestId, result: this.perform(method, params) });
        } catch (error: unknown) {
            this.send({ type: "responseError", requestId, message: errorMessage(error) });
        }
    }

    // Validates every request: the worker is untrusted and could send anything.
    private perform(method: HostMethod, params: unknown): unknown {
        const record = typeof params === "object" && params !== null ? (params as Record<string, unknown>) : {};
        switch (method) {
            case "editor.getActive":
                return this.editor.getActive();
            case "editor.replaceRange": {
                const text = record["text"];
                if (typeof text !== "string" || text.length > MAX_INSERT_LENGTH) {
                    throw new Error("text must be a string of at most 2 MB.");
                }
                this.editor.replaceRange(offset(record["from"]), offset(record["to"]), text);
                return null;
            }
            case "editor.setSelection":
                this.editor.setSelection(offset(record["from"]), offset(record["to"]));
                return null;
            case "window.showMessage": {
                const kind = record["kind"] === "warning" || record["kind"] === "error" ? record["kind"] : "info";
                this.editor.showMessage(this.extensionId, String(record["message"]).slice(0, MAX_MESSAGE_LENGTH), kind);
                return null;
            }
            default:
                throw new Error(`Unknown API method: ${String(method)}`);
        }
    }
}

function offset(value: unknown): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
        throw new Error("Offsets must be non-negative integers.");
    }
    return value;
}

/*
    Starts an extension's script the first time one of its commands runs, one worker per
    extension. Workers are stopped when extensions change or when a command hangs.
*/
export class ExtensionHost {
    private readonly workers = new Map<string, ExtensionWorker>();
    readonly onDidFail = new Emitter<{ extensionId: string; message: string }>();

    constructor(
        private readonly extensions: ExtensionService,
        private readonly editor: ExtensionHostEditor,
    ) {
        extensions.onDidChange.on(() => this.stopAll());
    }

    async runCommand(extensionId: string, command: string): Promise<void> {
        const worker = await this.workerFor(extensionId);
        await worker.run(command);
    }

    stopAll(): void {
        for (const worker of this.workers.values()) {
            worker.terminate();
        }
        this.workers.clear();
    }

    private async workerFor(extensionId: string): Promise<ExtensionWorker> {
        let worker = this.workers.get(extensionId);
        if (worker === undefined) {
            const { manifest, code } = await this.extensions.readMainScript(extensionId);
            worker = new ExtensionWorker(
                extensionId,
                code,
                manifest.contributes.commands.map((command) => command.command),
                this.editor,
                (crashed, message) => this.stop(crashed, message),
            );
            this.workers.set(extensionId, worker);
        }
        try {
            await worker.ready;
        } catch (error: unknown) {
            this.stop(worker, errorMessage(error));
            throw error;
        }
        return worker;
    }

    private stop(worker: ExtensionWorker, message: string): void {
        worker.terminate();
        if (this.workers.get(worker.extensionId) === worker) {
            this.workers.delete(worker.extensionId);
        }
        this.onDidFail.emit({ extensionId: worker.extensionId, message });
    }
}
