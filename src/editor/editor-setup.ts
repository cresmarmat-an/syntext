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
export const wrapCompartment = new Compartment();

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

export function baseEditorExtensions(behavior: EditorBehavior, wordWrap: boolean, isMac: boolean): Extension {
    return [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        codeFolding({ placeholderText: "..." }),
        foldGutter({ openText: "▾", closedText: "▸" }),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        EditorState.tabSize.of(4),
        indentUnit.of("    "),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        wrapCompartment.of(wordWrap ? EditorView.lineWrapping : []),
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
            ...closeBracketsKeymap,
            ...withoutReservedKeys(defaultKeymap),
            ...withoutReservedKeys(searchKeymap),
            ...historyKeymap,
            ...foldKeymap,
            ...completionKeymap,
            indentWithTab,
        ]),
    ];
}

export function wrapExtension(enabled: boolean): Extension {
    return enabled ? EditorView.lineWrapping : [];
}
