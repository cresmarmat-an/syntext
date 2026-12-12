import { StateEffect, type Extension, type Text } from "@codemirror/state";
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from "@codemirror/view";
import { INITIAL, type IGrammar, type StateStack } from "vscode-textmate";
import type { TextMateEngine } from "./engine";
import { FONT_STYLE_CLASSES, TOKEN_CLASS_PREFIX } from "./theme-css";
import { tokenizeLineBinary } from "./tokenize-line";
import { DEFAULT_FOREGROUND_INDEX, fontStyle, foregroundIndex } from "./token-metadata";

/*
    Incremental TextMate highlighting for CodeMirror. The plugin keeps the tokenizer state
    after every line it has seen, so an edit only re-tokenizes from the edited line down to
    the end of the viewport. Work is split into short slices so typing stays responsive in
    large files; until a slice finishes, the previous decorations are kept, mapped through edits.
*/

const SLICE_BUDGET_MS = 12;
// Lines longer than this are not tokenized (minified bundles); they render as plain text.
const MAX_LINE_LENGTH = 5_000;

const refreshHighlighting = StateEffect.define<null>();

const markCache = new Map<string, Decoration>();

function markFor(metadata: number): Decoration | null {
    const foreground = foregroundIndex(metadata);
    const style = fontStyle(metadata);
    if (foreground === DEFAULT_FOREGROUND_INDEX && style === 0) {
        return null;
    }
    const key = `${foreground}:${style}`;
    let mark = markCache.get(key);
    if (mark === undefined) {
        const classes = [`${TOKEN_CLASS_PREFIX}${foreground}`];
        for (const entry of FONT_STYLE_CLASSES) {
            if ((style & entry.bit) !== 0) {
                classes.push(entry.className);
            }
        }
        mark = Decoration.mark({ class: classes.join(" ") });
        markCache.set(key, mark);
    }
    return mark;
}

class LineTokenCache {
    // endStates[i] is the tokenizer state after line i + 1; tokens[i] are that line's tokens.
    readonly endStates: StateStack[] = [];
    readonly tokens: Array<Uint32Array | null> = [];

    get tokenizedLines(): number {
        return this.endStates.length;
    }

    // Drops everything from the given 1-based line on.
    invalidateFrom(line: number): void {
        const keep = Math.max(0, line - 1);
        this.endStates.length = Math.min(this.endStates.length, keep);
        this.tokens.length = Math.min(this.tokens.length, keep);
    }

    // Tokenizes forward until `lastLine` is covered or the deadline passes. Returns true when done.
    advance(grammar: IGrammar, doc: Text, lastLine: number, deadline: number): boolean {
        while (this.endStates.length < lastLine) {
            const lineNumber = this.endStates.length + 1;
            const previous = this.endStates[lineNumber - 2] ?? INITIAL;
            const text = doc.line(lineNumber).text;
            if (text.length > MAX_LINE_LENGTH) {
                this.endStates.push(previous);
                this.tokens.push(null);
            } else {
                const result = tokenizeLineBinary(grammar, text, previous);
                this.endStates.push(result.ruleStack);
                this.tokens.push(result.tokens);
            }
            if (performance.now() > deadline) {
                return this.endStates.length >= lastLine;
            }
        }
        return true;
    }
}

function createHighlighterPlugin(engine: TextMateEngine, scopeName: string) {
    return ViewPlugin.fromClass(
        class {
            decorations: DecorationSet = Decoration.none;
            private grammar: IGrammar | null = null;
            private cache = new LineTokenCache();
            private timer: ReturnType<typeof setTimeout> | null = null;
            private destroyed = false;
            private readonly stopListening: () => void;

            constructor(private readonly view: EditorView) {
                this.stopListening = engine.onDidReset.on(() => this.loadGrammar()).dispose;
                this.loadGrammar();
            }

            update(update: ViewUpdate): void {
                if (update.docChanged) {
                    let firstChanged = Number.MAX_SAFE_INTEGER;
                    update.changes.iterChangedRanges((_fromA, _toA, fromB) => {
                        firstChanged = Math.min(firstChanged, update.state.doc.lineAt(fromB).number);
                    });
                    this.cache.invalidateFrom(firstChanged);
                    this.decorations = this.decorations.map(update.changes);
                }
                const refreshed = update.transactions.some((tr) => tr.effects.some((effect) => effect.is(refreshHighlighting)));
                if (update.docChanged || update.viewportChanged || refreshed) {
                    this.highlight();
                }
            }

            destroy(): void {
                this.destroyed = true;
                this.stopListening();
                if (this.timer !== null) {
                    clearTimeout(this.timer);
                }
            }

            private loadGrammar(): void {
                const version = engine.version;
                void engine.loadGrammar(scopeName).then((grammar) => {
                    if (this.destroyed || version !== engine.version) {
                        return;
                    }
                    this.grammar = grammar;
                    this.cache = new LineTokenCache();
                    this.decorations = Decoration.none;
                    this.requestRefresh();
                });
            }

            private highlight(): void {
                if (this.grammar === null) {
                    return;
                }
                const doc = this.view.state.doc;
                const lastVisibleLine = doc.lineAt(this.view.viewport.to).number;
                const done = this.cache.advance(this.grammar, doc, lastVisibleLine, performance.now() + SLICE_BUDGET_MS);
                if (done) {
                    this.decorations = this.buildDecorations(doc);
                } else {
                    this.scheduleContinuation();
                }
            }

            private scheduleContinuation(): void {
                if (this.timer === null) {
                    this.timer = setTimeout(() => {
                        this.timer = null;
                        this.requestRefresh();
                    }, 0);
                }
            }

            // Decorations can only change inside an update, so continuations go through a transaction.
            private requestRefresh(): void {
                if (!this.destroyed) {
                    this.view.dispatch({ effects: refreshHighlighting.of(null) });
                }
            }

            private buildDecorations(doc: Text): DecorationSet {
                const ranges = [];
                let lastBuiltLine = 0;
                for (const visible of this.view.visibleRanges) {
                    // Two visible ranges can share a line around a fold; build each line once.
                    const first = Math.max(doc.lineAt(visible.from).number, lastBuiltLine + 1);
                    const last = doc.lineAt(visible.to).number;
                    lastBuiltLine = Math.max(lastBuiltLine, last);
                    for (let lineNumber = first; lineNumber <= last; lineNumber++) {
                        const tokens = this.cache.tokens[lineNumber - 1];
                        if (tokens === null || tokens === undefined) {
                            continue;
                        }
                        const line = doc.line(lineNumber);
                        for (let index = 0; index < tokens.length; index += 2) {
                            const start = tokens[index] ?? 0;
                            const end = index + 2 < tokens.length ? (tokens[index + 2] ?? line.length) : line.length;
                            const mark = end > start ? markFor(tokens[index + 1] ?? 0) : null;
                            if (mark !== null) {
                                ranges.push(mark.range(line.from + start, line.from + Math.min(end, line.length)));
                            }
                        }
                    }
                }
                return Decoration.set(ranges, true);
            }
        },
        { decorations: (plugin) => plugin.decorations },
    );
}

export function textMateHighlighting(engine: TextMateEngine, scopeName: string | undefined): Extension {
    return scopeName === undefined ? [] : createHighlighterPlugin(engine, scopeName);
}
