import { onBackButtonPress } from "@tauri-apps/api/app";
import type { PluginListener } from "@tauri-apps/api/core";
import type { BackStack } from "../ui/back-stack";

/*
    Lets the Android back gesture close Syntext's own sheets, menus and dialogs. The listener is
    held only while one is open: holding it takes Back away from the system, which otherwise
    sends the app to the background.
*/
export function bindAndroidBackButton(stack: BackStack, reportError: (error: unknown) => void): void {
    let listener: Promise<PluginListener> | null = null;
    const sync = (depth: number): void => {
        if (depth > 0 && listener === null) {
            listener = onBackButtonPress(() => {
                stack.closeTop();
            });
            listener.catch((error: unknown) => {
                listener = null;
                reportError(error);
            });
        } else if (depth === 0 && listener !== null) {
            const pending = listener;
            listener = null;
            pending.then((handle) => handle.unregister()).catch(reportError);
        }
    };
    stack.onDidChangeDepth.on(sync);
    sync(stack.depth);
}
