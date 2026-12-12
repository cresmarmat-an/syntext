/*
    Messages between Syntext and an extension's sandboxed worker (extension API version 1).
    Everything crosses the boundary as structured-clone data; nothing else is shared.
*/

export interface ActiveEditorInfo {
    path: string;
    languageId: string;
    text: string;
    // UTF-16 offsets into text.
    selection: { from: number; to: number };
}

export interface HostRequestMap {
    "editor.getActive": { params: Record<string, never>; result: ActiveEditorInfo | null };
    "editor.replaceRange": { params: { from: number; to: number; text: string }; result: null };
    "editor.setSelection": { params: { from: number; to: number }; result: null };
    "window.showMessage": { params: { message: string; kind: "info" | "warning" | "error" }; result: null };
}

export type HostMethod = keyof HostRequestMap;

export type MainToWorker =
    | { type: "activate"; extensionId: string; code: string; declaredCommands: string[] }
    | { type: "runCommand"; requestId: number; command: string }
    | { type: "response"; requestId: number; result: unknown }
    | { type: "responseError"; requestId: number; message: string };

export type WorkerToMain =
    | { type: "activated" }
    | { type: "activationFailed"; message: string }
    | { type: "commandFinished"; requestId: number }
    | { type: "commandFailed"; requestId: number; message: string }
    | { type: "request"; requestId: number; method: HostMethod; params: unknown }
    | { type: "log"; message: string };

export const EXTENSION_API_VERSION = 1;
