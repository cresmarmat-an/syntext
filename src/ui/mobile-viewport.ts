import { DisposableStore, Emitter, toDisposable, type Disposable } from "../core/emitter";

// The keyboard must take at least this share of the screen's height to count as open.
const KEYBOARD_SHARE = 0.15;
// Smaller drops come from a browser toolbar or rounding, not a keyboard.
const KEYBOARD_MIN_PX = 100;

/*
    Tells from the visible height whether the on-screen keyboard is up. The tallest height seen
    at a width is the screen without a keyboard; rotating the phone changes the width, so each
    orientation keeps its own tallest height.
*/
export class KeyboardEstimator {
    private readonly fullHeights = new Map<number, number>();

    isOpen(width: number, visibleHeight: number): boolean {
        if (!(width > 0) || !(visibleHeight > 0)) {
            return false;
        }
        const key = Math.round(width);
        const full = Math.max(this.fullHeights.get(key) ?? 0, visibleHeight);
        this.fullHeights.set(key, full);
        return full - visibleHeight >= Math.max(KEYBOARD_MIN_PX, full * KEYBOARD_SHARE);
    }
}

/*
    Keeps the phone layout inside the part of the screen the keyboard leaves free. Android's
    WebView shrinks only the visual viewport when the keyboard opens, so a layout sized to the
    window would put the bottom bar and the coding keys under the keyboard. The workbench
    reads --app-height and --app-top, and the root element gets "keyboard-open".
*/
export class MobileViewport implements Disposable {
    readonly onDidChangeKeyboard = new Emitter<boolean>();
    private readonly estimator = new KeyboardEstimator();
    private readonly disposables = new DisposableStore();
    private keyboardOpen = false;
    private frame = 0;

    constructor(private readonly root: HTMLElement) {
        const schedule = (): void => {
            if (this.frame === 0) {
                this.frame = requestAnimationFrame(() => {
                    this.frame = 0;
                    this.update();
                });
            }
        };
        const viewport = window.visualViewport;
        const targets: EventTarget[] = viewport === null ? [window] : [window, viewport];
        for (const target of targets) {
            target.addEventListener("resize", schedule);
            target.addEventListener("scroll", schedule);
        }
        this.disposables.add(
            toDisposable(() => {
                cancelAnimationFrame(this.frame);
                for (const target of targets) {
                    target.removeEventListener("resize", schedule);
                    target.removeEventListener("scroll", schedule);
                }
            }),
        );
        this.update();
    }

    dispose(): void {
        this.disposables.dispose();
        this.onDidChangeKeyboard.clear();
    }

    private update(): void {
        const viewport = window.visualViewport;
        const width = viewport?.width ?? window.innerWidth;
        const height = viewport?.height ?? window.innerHeight;
        const top = viewport?.offsetTop ?? 0;
        this.root.style.setProperty("--app-height", `${height}px`);
        this.root.style.setProperty("--app-top", `${top}px`);
        const open = this.estimator.isOpen(width, height);
        if (open !== this.keyboardOpen) {
            this.keyboardOpen = open;
            this.root.classList.toggle("keyboard-open", open);
            this.onDidChangeKeyboard.emit(open);
        }
    }
}
