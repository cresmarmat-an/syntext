export interface SearchOptions {
    query: string;
    isRegex: boolean;
    matchCase: boolean;
    wholeWord: boolean;
}

export interface LineMatch {
    // 1-based line number.
    line: number;
    // 0-based UTF-16 offsets within the line text.
    start: number;
    end: number;
    lineText: string;
}

export type CompileResult = { ok: true; pattern: RegExp } | { ok: false; error: string };

const MAX_MATCHES_PER_TEXT = 10_000;

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Builds a global, multiline-safe regular expression for the given options.
export function compileSearch(options: SearchOptions): CompileResult {
    if (options.query.length === 0) {
        return { ok: false, error: "Enter text to search for." };
    }
    let source = options.isRegex ? options.query : escapeRegExp(options.query);
    if (options.wholeWord) {
        source = `\\b(?:${source})\\b`;
    }
    const flags = options.matchCase ? "gu" : "giu";
    try {
        return { ok: true, pattern: new RegExp(source, flags) };
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, error: `Invalid regular expression: ${message}` };
    }
}

// Finds matches line by line. Empty matches are skipped so patterns like `a*` terminate.
export function findInText(text: string, pattern: RegExp, limit = MAX_MATCHES_PER_TEXT): LineMatch[] {
    const matches: LineMatch[] = [];
    const lines = text.split(/\r\n|\r|\n/);
    for (let lineIndex = 0; lineIndex < lines.length && matches.length < limit; lineIndex += 1) {
        const lineText = lines[lineIndex] ?? "";
        pattern.lastIndex = 0;
        let result = pattern.exec(lineText);
        while (result !== null && matches.length < limit) {
            const matched = result[0];
            if (matched.length === 0) {
                pattern.lastIndex = advancePastEmptyMatch(lineText, pattern.lastIndex);
            } else {
                matches.push({ line: lineIndex + 1, start: result.index, end: result.index + matched.length, lineText });
            }
            result = pattern.exec(lineText);
        }
    }
    return matches;
}

export interface ReplaceResult {
    text: string;
    count: number;
}

/*
    Replaces every non-empty match. In regex mode the replacement may use $1, $<name> and $&,
    following String.prototype.replace. In plain mode `$` is literal.
*/
export function replaceInText(text: string, options: SearchOptions, replacement: string): ReplaceResult | { error: string } {
    const compiled = compileSearch(options);
    if (!compiled.ok) {
        return { error: compiled.error };
    }
    let count = 0;
    const literalReplacement = options.isRegex ? null : replacement;
    const result = text.replace(compiled.pattern, (...args: unknown[]) => {
        const matched = String(args[0]);
        if (matched.length === 0) {
            return matched;
        }
        count += 1;
        if (literalReplacement !== null) {
            return literalReplacement;
        }
        return expandReplacement(replacement, args);
    });
    return { text: result, count };
}

function expandReplacement(template: string, args: unknown[]): string {
    const lastArg = args[args.length - 1];
    const hasGroups = typeof lastArg === "object" && lastArg !== null;
    const groups = hasGroups ? (lastArg as Record<string, string | undefined>) : {};
    const captureEnd = hasGroups ? args.length - 3 : args.length - 2;
    const captures = args.slice(1, captureEnd).map((value) => (value === undefined ? "" : String(value)));
    const matched = String(args[0]);

    return template.replace(/\$(\$|&|\d{1,2}|<([^>]+)>)/g, (token: string, body: string, name: string | undefined) => {
        if (body === "$") {
            return "$";
        }
        if (body === "&") {
            return matched;
        }
        if (name !== undefined) {
            return groups[name] ?? "";
        }
        const index = Number(body);
        return index >= 1 && index <= captures.length ? (captures[index - 1] ?? "") : token;
    });
}

function advancePastEmptyMatch(text: string, index: number): number {
    const code = text.codePointAt(index);
    return index + (code !== undefined && code > 0xffff ? 2 : 1);
}
