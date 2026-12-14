/*
    Keybindings are written as "ctrl+shift+p", "alt+left" or "f12". "mod" means Ctrl on
    Windows, Linux and Android and Cmd on macOS. Chords (two key presses) are not supported.
*/

export interface Keybinding {
    ctrl: boolean;
    shift: boolean;
    alt: boolean;
    meta: boolean;
    // Lowercase KeyboardEvent.key, with named keys normalized ("arrowleft", "escape").
    key: string;
}

export interface KeyEventLike {
    key: string;
    // Physical key, used when the browser reports the key itself as "Unidentified".
    code?: string;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    metaKey: boolean;
}

const KEY_ALIASES: Readonly<Record<string, string>> = {
    left: "arrowleft",
    right: "arrowright",
    up: "arrowup",
    down: "arrowdown",
    esc: "escape",
    return: "enter",
    space: " ",
    del: "delete",
    plus: "+",
};

const DISPLAY_NAMES: Readonly<Record<string, string>> = {
    arrowleft: "Left",
    arrowright: "Right",
    arrowup: "Up",
    arrowdown: "Down",
    escape: "Esc",
    " ": "Space",
    enter: "Enter",
    tab: "Tab",
    backspace: "Backspace",
    delete: "Delete",
};

export class KeybindingSyntaxError extends Error {
    override readonly name = "KeybindingSyntaxError";
}

export function parseKeybinding(text: string, isMac: boolean): Keybinding {
    const parts = text.toLowerCase().trim().split("+");
    // "ctrl++" names the plus key: splitting leaves two empty parts at the end.
    if (parts.length >= 2 && parts[parts.length - 1] === "" && parts[parts.length - 2] === "") {
        parts.splice(parts.length - 2, 2, "plus");
    }
    const binding: Keybinding = { ctrl: false, shift: false, alt: false, meta: false, key: "" };
    for (const [index, part] of parts.entries()) {
        const isLast = index === parts.length - 1;
        if (part === "") {
            throw new KeybindingSyntaxError(`"${text}" has an empty key.`);
        }
        if (!isLast) {
            applyModifier(binding, part, isMac, text);
            continue;
        }
        binding.key = KEY_ALIASES[part] ?? part;
    }
    if (binding.key.length === 0) {
        throw new KeybindingSyntaxError(`"${text}" has no key.`);
    }
    return binding;
}

function applyModifier(binding: Keybinding, part: string, isMac: boolean, text: string): void {
    switch (part) {
        case "ctrl":
            binding.ctrl = true;
            return;
        case "shift":
            binding.shift = true;
            return;
        case "alt":
        case "option":
            binding.alt = true;
            return;
        case "meta":
        case "cmd":
            binding.meta = true;
            return;
        case "mod":
            if (isMac) {
                binding.meta = true;
            } else {
                binding.ctrl = true;
            }
            return;
        default:
            throw new KeybindingSyntaxError(`"${part}" in "${text}" is not a modifier (ctrl, shift, alt, meta, mod).`);
    }
}

/*
    The pressed key in Keybinding form. WebKitGTK reports Shift+Tab as "Unidentified" (X11 sends
    it as a separate back-tab key), so the physical key code stands in when the key is unknown.
*/
function eventKey(event: KeyEventLike): string {
    const key = event.key.toLowerCase();
    if (key !== "unidentified" || event.code === undefined || event.code === "") {
        return key;
    }
    const letterOrDigit = /^(?:Key|Digit)(.)$/.exec(event.code);
    return (letterOrDigit?.[1] ?? event.code).toLowerCase();
}

export function matchesKeybinding(binding: Keybinding, event: KeyEventLike): boolean {
    if (binding.ctrl !== event.ctrlKey || binding.alt !== event.altKey || binding.meta !== event.metaKey) {
        return false;
    }
    const key = eventKey(event);
    // Shifted symbols ("?" for shift+/) already carry shift in the key itself.
    const shiftMatters = key.length > 1 || /[a-z0-9]/.test(key);
    if (shiftMatters && binding.shift !== event.shiftKey) {
        return false;
    }
    return key === binding.key;
}

export function formatKeybinding(binding: Keybinding, isMac: boolean): string {
    const parts: string[] = [];
    if (binding.ctrl) {
        parts.push(isMac ? "⌃" : "Ctrl");
    }
    if (binding.alt) {
        parts.push(isMac ? "⌥" : "Alt");
    }
    if (binding.shift) {
        parts.push(isMac ? "⇧" : "Shift");
    }
    if (binding.meta) {
        parts.push(isMac ? "⌘" : "Meta");
    }
    const key = DISPLAY_NAMES[binding.key] ?? (binding.key.length === 1 ? binding.key.toUpperCase() : capitalize(binding.key));
    parts.push(key);
    return parts.join(isMac ? "" : "+");
}

function capitalize(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

const MODIFIER_KEYS = new Set(["control", "shift", "alt", "meta", "altgraph", "os", "capslock", "fn", "dead", "unidentified", "process"]);

const KEY_WRITE_NAMES: Readonly<Record<string, string>> = { " ": "space", "+": "plus" };

/*
    The keybinding a key press makes, for recording a new shortcut. Null while only modifiers
    are held, or for keys that cannot be told apart reliably.
*/
export function keybindingFromEvent(event: KeyEventLike): Keybinding | null {
    const key = eventKey(event);
    if (key.length === 0 || MODIFIER_KEYS.has(key)) {
        return null;
    }
    return { ctrl: event.ctrlKey, shift: event.shiftKey, alt: event.altKey, meta: event.metaKey, key };
}

// Writes a keybinding in the text form parseKeybinding reads, without "mod".
export function serializeKeybinding(binding: Keybinding): string {
    const parts: string[] = [];
    if (binding.ctrl) {
        parts.push("ctrl");
    }
    if (binding.alt) {
        parts.push("alt");
    }
    if (binding.shift) {
        parts.push("shift");
    }
    if (binding.meta) {
        parts.push("meta");
    }
    parts.push(KEY_WRITE_NAMES[binding.key] ?? binding.key);
    return parts.join("+");
}

export function sameKeybinding(left: Keybinding, right: Keybinding): boolean {
    return left.ctrl === right.ctrl && left.shift === right.shift && left.alt === right.alt && left.meta === right.meta && left.key === right.key;
}
