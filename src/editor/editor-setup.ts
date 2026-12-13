import { closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, codeFolding, foldGutter, foldKeymap, indentOnInput, indentUnit } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
    crosshairCursor,
    drawSelection,
    dropCursor,
    EditorView,
    highlightActiveLine,
    highlightActiveLineGutter,
    highlightSpecialChars,
    keymap,
    lineNumbers,
    rectangularSelection,
    type KeyBinding,
} from "@codemirror/view";

// Per-editor settings that change at runtime.
export const languageCompartment = new Compartment();
export const preferencesCompartment = new Compartment();

// The editor options on the Settings page, applied to every open editor when they change.
export interface EditorPreferences {
    tabSize: number;
    insertSpaces: boolean;
    wordWrap: boolean;
    lineNumbers: boolean;
    highlightActiveLine: boolean;
    bracketMatching: boolean;
    autoCloseBrackets: boolean;
}

/*
    Keys Syntext uses for workspace commands (Ctrl+G go to line, Alt+Left/Right history), taken
    out of CodeMirror's defaults so the application command runs instead.
*/
const KEYS_RESERVED_FOR_APP = new Set(["Mod-g", "Alt-ArrowLeft", "Alt-ArrowRight"]);

function withoutReservedKeys(bindings: readonly KeyBinding[]): KeyBinding[] {
    return bindings.filter((binding) => binding.key === undefined || !KEYS_RESERVED_FOR_APP.has(binding.key));
}

export interface EditorBehavior {
    // Ctrl or Cmd click on a word.
    onDefinitionClick(view: EditorView, position: number): void;
}

/*
    Everything the Settings page can switch, kept in one compartment. It sits first in the editor's
    extensions so the line numbers stay left of the fold gutter and closing-bracket keys win over
    the default keymap.
*/
export function preferencesExtension(preferences: EditorPreferences): Extension {
    return [
        preferences.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
        preferences.highlightActiveLine ? highlightActiveLine() : [],
        preferences.bracketMatching ? bracketMatching() : [],
        preferences.autoCloseBrackets ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : [],
        preferences.wordWrap ? EditorView.lineWrapping : [],
        EditorState.tabSize.of(preferences.tabSize),
        indentUnit.of(preferences.insertSpaces ? " ".repeat(preferences.tabSize) : "\t"),
    ];
}

export function baseEditorExtensions(behavior: EditorBehavior, preferences: EditorPreferences, isMac: boolean): Extension {
    return [
        preferencesCompartment.of(preferencesExtension(preferences)),
        highlightSpecialChars(),
        history(),
        codeFolding({ placeholderText: "..." }),
        foldGutter({ openText: "▾", closedText: "▸" }),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        rectangularSelection(),
        crosshairCursor(),
        highlightSelectionMatches(),
        search({ top: true }),
        languageCompartment.of([]),
        EditorView.domEventHandlers({
            mousedown: (event, view) => {
                const modifier = isMac ? event.metaKey : event.ctrlKey;
                if (!modifier || event.button !== 0) {
                    return false;
                }
                const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
                if (position === null) {
                    return false;
                }
                event.preventDefault();
                behavior.onDefinitionClick(view, position);
                return true;
            },
        }),
        keymap.of([
            ...withoutReservedKeys(defaultKeymap),
            ...withoutReservedKeys(searchKeymap),
            ...historyKeymap,
            ...foldKeymap,
            ...completionKeymap,
            indentWithTab,
        ]),
    ];
}
