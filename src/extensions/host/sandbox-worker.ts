/// <reference lib="webworker" />
import { EXTENSION_API_VERSION, type HostMethod, type HostRequestMap, type MainToWorker, type WorkerToMain } from "./protocol";

/*
    Runs one extension's script. Network, storage and nested workers are removed from the
    global scope before the script loads, and the page's Content Security Policy (inherited by
    this inline worker) blocks loading remote code. This isolates extensions from the app and
    from each other; it is not a hardened security boundary, so only install extensions you trust.
*/

declare const self: DedicatedWorkerGlobalScope;

const REMOVED_GLOBALS = [
    "fetch",
    "XMLHttpRequest",
    "WebSocket",
    "WebTransport",
    "EventSource",
    "importScripts",
    "indexedDB",
    "caches",
    "Worker",
    "SharedWorker",
    "BroadcastChannel",
    "navigator",
];

// Removes each name from the global object and from every prototype it inherits from.
function removeGlobals(names: readonly string[]): void {
    for (let target: object | null = self; target !== null; target = Object.getPrototypeOf(target) as object | null) {
        for (const name of names) {
            if (!Object.prototype.hasOwnProperty.call(target, name)) {
                continue;
            }
            try {
                Object.defineProperty(target, name, { value: undefined, configurable: false, writable: false });
            } catch {
                // A few engines refuse to redefine some globals; CSP still blocks their network use.
            }
        }
    }
}

removeGlobals(REMOVED_GLOBALS);

const post = (message: WorkerToMain): void => self.postMessage(message);

let nextRequestId = 1;
const pendingRequests = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
const commandHandlers = new Map<string, () => unknown>();
let declaredCommands = new Set<string>();

function request<M extends HostMethod>(method: M, params: HostRequestMap[M]["params"]): Promise<HostRequestMap[M]["result"]> {
    const requestId = nextRequestId++;
    return new Promise((resolve, reject) => {
        pendingRequests.set(requestId, { resolve: resolve as (value: unknown) => void, reject });
        post({ type: "request", requestId, method, params });
    });
}

function requireNumber(value: unknown, name: string): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
        throw new TypeError(`${name} must be a non-negative integer.`);
    }
    return value;
}

function createApi(extensionId: string) {
    return Object.freeze({
        apiVersion: EXTENSION_API_VERSION,
        extensionId,
        commands: Object.freeze({
            register(command: string, handler: () => unknown): void {
                if (!declaredCommands.has(command)) {
                    throw new Error(`Command "${command}" is not listed under contributes.commands in extension.json.`);
                }
                if (typeof handler !== "function") {
                    throw new TypeError("The command handler must be a function.");
                }
                commandHandlers.set(command, handler);
            },
        }),
        editor: Object.freeze({
            getActive: () => request("editor.getActive", {}),
            replaceRange: (from: number, to: number, text: string) =>
                request("editor.replaceRange", { from: requireNumber(from, "from"), to: requireNumber(to, "to"), text: String(text) }),
            setSelection: (from: number, to: number) => request("editor.setSelection", { from: requireNumber(from, "from"), to: requireNumber(to, "to") }),
        }),
        window: Object.freeze({
            showMessage: (message: string, kind: "info" | "warning" | "error" = "info") =>
                request("window.showMessage", { message: String(message), kind: kind === "warning" || kind === "error" ? kind : "info" }),
        }),
        log: (...values: unknown[]) => post({ type: "log", message: values.map(String).join(" ") }),
    });
}

function describeError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

async function activate(extensionId: string, code: string, commands: string[]): Promise<void> {
    declaredCommands = new Set(commands);
    const moduleUrl = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    try {
        const module = (await import(/* @vite-ignore */ moduleUrl)) as { activate?: unknown };
        if (typeof module.activate !== "function") {
            throw new Error("The script must export an activate(syntext) function.");
        }
        await (module.activate as (api: unknown) => unknown)(createApi(extensionId));
        post({ type: "activated" });
    } catch (error: unknown) {
        post({ type: "activationFailed", message: describeError(error) });
    } finally {
        URL.revokeObjectURL(moduleUrl);
    }
}

async function runCommand(requestId: number, command: string): Promise<void> {
    const handler = commandHandlers.get(command);
    if (handler === undefined) {
        post({ type: "commandFailed", requestId, message: `The extension did not register "${command}" in activate().` });
        return;
    }
    try {
        await handler();
        post({ type: "commandFinished", requestId });
    } catch (error: unknown) {
        post({ type: "commandFailed", requestId, message: describeError(error) });
    }
}

self.addEventListener("message", (event: MessageEvent<MainToWorker>) => {
    const message = event.data;
    switch (message.type) {
        case "activate":
            void activate(message.extensionId, message.code, message.declaredCommands);
            return;
        case "runCommand":
            void runCommand(message.requestId, message.command);
            return;
        case "response":
            pendingRequests.get(message.requestId)?.resolve(message.result);
            pendingRequests.delete(message.requestId);
            return;
        case "responseError":
            pendingRequests.get(message.requestId)?.reject(new Error(message.message));
            pendingRequests.delete(message.requestId);
            return;
    }
});
