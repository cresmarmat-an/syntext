import { INITIAL, type IGrammar, type StateStack } from "vscode-textmate";
import { extractSymbols, type DocumentSymbol, type ScopedToken } from "../core/symbols";
import { tokenizeLineWithScopes } from "./textmate/tokenize-line";

/*
    Builds the outline of a document from its grammar's scopes. Runs in slices and yields to
    the event loop between them so a large file does not freeze typing.
*/

const SLICE_BUDGET_MS = 8;
const MAX_SCANNED_LINES = 20_000;
const MAX_LINE_LENGTH = 5_000;

export type CancellationCheck = () => boolean;

export async function scanSymbols(grammar: IGrammar, lines: readonly string[], isCancelled: CancellationCheck): Promise<DocumentSymbol[] | null> {
    const tokens: ScopedToken[] = [];
    let state: StateStack = INITIAL;
    let sliceStart = performance.now();
    const lineCount = Math.min(lines.length, MAX_SCANNED_LINES);

    for (let index = 0; index < lineCount; index++) {
        const text = lines[index] ?? "";
        if (text.length <= MAX_LINE_LENGTH) {
            const result = tokenizeLineWithScopes(grammar, text, state);
            state = result.ruleStack;
            for (const token of result.tokens) {
                tokens.push({ line: index + 1, startIndex: token.startIndex, endIndex: token.endIndex, scopes: token.scopes });
            }
        }
        if (performance.now() - sliceStart > SLICE_BUDGET_MS) {
            await yieldToEventLoop();
            if (isCancelled()) {
                return null;
            }
            sliceStart = performance.now();
        }
    }
    return extractSymbols(tokens, (line) => lines[line - 1] ?? "");
}

function yieldToEventLoop(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
}
