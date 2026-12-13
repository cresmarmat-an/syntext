import type { SettingControl } from "../../app/settings-schema";
import { h } from "../dom";

export interface ThemeOption {
    value: string;
    label: string;
}

// What a control needs from the page: the current value, and where to send a new one.
export interface ControlBinding {
    read(): unknown;
    // Returns false when the value was refused, so the control can show it is invalid.
    write(raw: unknown): boolean;
    colorThemes(): ThemeOption[];
    iconThemes(): ThemeOption[];
}

export interface SettingControlElement {
    readonly element: HTMLElement;
    // Shows the stored value again, after it changed elsewhere or was reset.
    refresh(): void;
}

const NO_ICON_THEME = "";

export function createControl(control: SettingControl, label: string, binding: ControlBinding): SettingControlElement {
    switch (control.kind) {
        case "toggle":
            return toggleControl(label, binding);
        case "number":
            return numberControl(control, label, binding);
        case "choice":
            return selectControl(label, binding, () => [...control.options], (value) => value);
        case "text":
            return textControl(control.placeholder, label, binding);
        case "list":
            return listControl(control.placeholder, label, binding);
        case "colorTheme":
            return selectControl(label, binding, () => withMissingOption(binding.colorThemes(), binding.read()), (value) => value);
        case "iconTheme":
            return selectControl(
                label,
                binding,
                () => [{ value: NO_ICON_THEME, label: "None (built-in icons)" }, ...withMissingOption(binding.iconThemes(), binding.read())],
                (value) => (value === NO_ICON_THEME ? null : value),
                (stored) => (stored === null ? NO_ICON_THEME : String(stored)),
            );
    }
}

// A theme whose extension was removed is still the saved choice, so it stays in the list.
function withMissingOption(options: ThemeOption[], current: unknown): ThemeOption[] {
    if (typeof current !== "string" || current === NO_ICON_THEME || options.some((option) => option.value === current)) {
        return options;
    }
    return [...options, { value: current, label: `${current} (not installed)` }];
}

function toggleControl(label: string, binding: ControlBinding): SettingControlElement {
    const button = h("button", { className: "settings-switch", attrs: { type: "button", role: "switch", "aria-label": label } }, h("span", { className: "settings-switch-knob" }));
    const refresh = (): void => button.setAttribute("aria-checked", String(binding.read() === true));
    button.addEventListener("click", () => {
        binding.write(binding.read() !== true);
        refresh();
    });
    refresh();
    return { element: button, refresh };
}

function numberControl(control: Extract<SettingControl, { kind: "number" }>, label: string, binding: ControlBinding): SettingControlElement {
    const input = h("input", {
        className: "settings-input settings-number",
        attrs: { type: "number", min: String(control.min), max: String(control.max), step: String(control.step), "aria-label": label },
    });
    const refresh = (): void => {
        input.value = String(binding.read());
        input.classList.remove("invalid");
    };
    input.addEventListener("change", () => {
        input.classList.toggle("invalid", !binding.write(input.value));
        if (!input.classList.contains("invalid")) {
            // Shows the value as stored, after rounding to the step and limiting to the range.
            refresh();
        }
    });
    refresh();
    const element = h("div", { className: "settings-number-field" }, input, h("span", { className: "settings-unit", text: control.unit }));
    return { element, refresh };
}

function selectControl(
    label: string,
    binding: ControlBinding,
    options: () => ThemeOption[],
    toStored: (value: string) => unknown,
    fromStored: (stored: unknown) => string = (stored) => String(stored),
): SettingControlElement {
    const select = h("select", { className: "settings-input settings-select", attrs: { "aria-label": label } });
    const refresh = (): void => {
        const current = fromStored(binding.read());
        select.replaceChildren(...options().map((option) => h("option", { text: option.label, attrs: { value: option.value } })));
        select.value = current;
    };
    select.addEventListener("change", () => {
        binding.write(toStored(select.value));
        refresh();
    });
    refresh();
    return { element: select, refresh };
}

function textControl(placeholder: string, label: string, binding: ControlBinding): SettingControlElement {
    const input = h("input", { className: "settings-input settings-text", attrs: { type: "text", placeholder, spellcheck: "false", autocomplete: "off", "aria-label": label } });
    const refresh = (): void => {
        input.value = String(binding.read());
        input.classList.remove("invalid");
    };
    input.addEventListener("change", () => {
        if (binding.write(input.value)) {
            // Shows the value as stored, trimmed and without repeats.
            refresh();
        } else {
            input.classList.add("invalid");
        }
    });
    refresh();
    return { element: input, refresh };
}

function listControl(placeholder: string, label: string, binding: ControlBinding): SettingControlElement {
    const textarea = h("textarea", { className: "settings-input settings-list", attrs: { rows: "5", placeholder, spellcheck: "false", "aria-label": label } });
    const refresh = (): void => {
        const value = binding.read();
        textarea.value = Array.isArray(value) ? value.join("\n") : "";
        textarea.classList.remove("invalid");
    };
    textarea.addEventListener("change", () => {
        if (binding.write(textarea.value)) {
            // Shows the value as stored, trimmed and without repeats.
            refresh();
        } else {
            textarea.classList.add("invalid");
        }
    });
    refresh();
    return { element: textarea, refresh };
}
