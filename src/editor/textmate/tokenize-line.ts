import type { IGrammar, ITokenizeLineResult, ITokenizeLineResult2, StateStack } from "vscode-textmate";

/*
    A per-line time limit guards against grammars with runaway regular expressions. The first
    time a rule is used it is also compiled, which can exceed a tight limit and cut a normal
    line short, so a line that stopped early is retried once with a generous limit.
*/

const FIRST_ATTEMPT_LIMIT_MS = 30;
const RETRY_LIMIT_MS = 500;

export function tokenizeLineBinary(grammar: IGrammar, text: string, state: StateStack): ITokenizeLineResult2 {
    const result = grammar.tokenizeLine2(text, state, FIRST_ATTEMPT_LIMIT_MS);
    return result.stoppedEarly ? grammar.tokenizeLine2(text, state, RETRY_LIMIT_MS) : result;
}

export function tokenizeLineWithScopes(grammar: IGrammar, text: string, state: StateStack): ITokenizeLineResult {
    const result = grammar.tokenizeLine(text, state, FIRST_ATTEMPT_LIMIT_MS);
    return result.stoppedEarly ? grammar.tokenizeLine(text, state, RETRY_LIMIT_MS) : result;
}
