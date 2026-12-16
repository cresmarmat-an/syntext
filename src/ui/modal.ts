import { backStack } from "./back-stack";
import { h } from "./dom";

export interface ModalChoice<T> {
    label: string;
    value: T;
    kind?: "primary" | "danger" | "default";
}

/*
    In-app dialogs, styled like the rest of Syntext on every platform. Escape and clicks on the
    backdrop resolve with the cancel value.
*/
export function showChoice<T>(title: string, message: string, choices: ReadonlyArray<ModalChoice<T>>, cancelValue: T): Promise<T> {
    return new Promise((resolve) => {
        const buttons = choices.map((choice) => {
            const button = h("button", { className: `modal-button ${choice.kind ?? "default"}`, text: choice.label, attrs: { type: "button" } });
            button.addEventListener("click", () => close(choice.value));
            return button;
        });
        const dialog = h(
            "div",
            { className: "modal card", attrs: { role: "dialog", "aria-modal": "true", "aria-label": title } },
            h("div", { className: "modal-title", text: title }),
            h("div", { className: "modal-message", text: message }),
            h("div", { className: "modal-actions" }, ...buttons),
        );
        const mounted = mountBackdrop(dialog, () => close(cancelValue));
        const close = (value: T): void => {
            mounted.unmount();
            resolve(value);
        };
        (buttons.find((_button, index) => choices[index]?.kind === "primary") ?? buttons[0])?.focus();
    });
}

export interface PromptOptions {
    title: string;
    placeholder: string;
    confirmLabel: string;
    initialValue?: string;
    // Hides what is typed, for passwords.
    secret?: boolean;
    // Returns an error message for invalid input, or null.
    validate?: (value: string) => string | null;
}

export function showPrompt(options: PromptOptions): Promise<string | null> {
    return new Promise((resolve) => {
        const input = h("input", { className: "modal-input", attrs: { type: options.secret === true ? "password" : "text", placeholder: options.placeholder, spellcheck: "false", autocomplete: "off" } });
        input.value = options.initialValue ?? "";
        const error = h("div", { className: "modal-error" });
        const confirm = h("button", { className: "modal-button primary", text: options.confirmLabel, attrs: { type: "button" } });
        const cancel = h("button", { className: "modal-button default", text: "Cancel", attrs: { type: "button" } });
        const dialog = h(
            "div",
            { className: "modal card", attrs: { role: "dialog", "aria-modal": "true", "aria-label": options.title } },
            h("div", { className: "modal-title", text: options.title }),
            input,
            error,
            h("div", { className: "modal-actions" }, cancel, confirm),
        );
        const mounted = mountBackdrop(dialog, () => close(null));
        const close = (value: string | null): void => {
            mounted.unmount();
            resolve(value);
        };
        const submit = (): void => {
            const problem = options.validate?.(input.value) ?? null;
            if (problem !== null) {
                error.textContent = problem;
                return;
            }
            close(input.value);
        };
        confirm.addEventListener("click", submit);
        cancel.addEventListener("click", () => close(null));
        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                submit();
            }
        });
        input.focus();
        input.select();
    });
}

interface MountedDialog {
    unmount(): void;
}

function mountBackdrop(dialog: HTMLElement, onDismiss: () => void): MountedDialog {
    const backdrop = h("div", { className: "modal-backdrop" }, dialog);
    backdrop.addEventListener("mousedown", (event) => {
        if (event.target === backdrop) {
            onDismiss();
        }
    });
    backdrop.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            event.stopPropagation();
            onDismiss();
        }
    });
    document.body.append(backdrop);
    // Back on Android dismisses the dialog like Escape.
    const back = backStack.push(onDismiss);
    return {
        unmount: () => {
            back.dispose();
            backdrop.remove();
        },
    };
}
