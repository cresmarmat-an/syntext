import { Emitter, type Disposable } from "../core/emitter";

/*
    Things the Android back gesture closes, newest last: an open sheet, the command palette, a
    menu or a dialog. Each overlay adds itself when it opens and removes itself when it closes,
    however it closed. Back closes the newest one; with none open, the system handles Back.
*/
export class BackStack {
    readonly onDidChangeDepth = new Emitter<number>();
    private readonly closers: Array<() => void> = [];

    get depth(): number {
        return this.closers.length;
    }

    // Adds an overlay. Dispose the result when the overlay closes by any route.
    push(close: () => void): Disposable {
        const entry = (): void => close();
        this.closers.push(entry);
        this.onDidChangeDepth.emit(this.closers.length);
        return {
            dispose: () => {
                const index = this.closers.lastIndexOf(entry);
                if (index === -1) {
                    return;
                }
                this.closers.splice(index, 1);
                this.onDidChangeDepth.emit(this.closers.length);
            },
        };
    }

    // Closes the newest overlay. Returns false when nothing was open.
    closeTop(): boolean {
        const close = this.closers[this.closers.length - 1];
        if (close === undefined) {
            return false;
        }
        close();
        return true;
    }
}

// One stack for the whole window, shared by every overlay.
export const backStack = new BackStack();
