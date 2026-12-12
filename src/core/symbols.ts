export type SymbolKind = "function" | "class" | "type" | "module" | "heading";

export interface DocumentSymbol {
    name: string;
    kind: SymbolKind;
    // 1-based line and 0-based UTF-16 column of the name.
    line: number;
    column: number;
}

export interface ScopedToken {
    line: number;
    startIndex: number;
    endIndex: number;
    scopes: readonly string[];
}

/*
    Grammar scopes that mark the name in a declaration, matched against the innermost scope.
    These follow the TextMate naming conventions that VS Code grammars share, so any installed
    grammar feeds the outline and navigation. A bare "entity.name.type" is left out on purpose:
    grammars use it for type references (parameter annotations, impl targets, primitives).
*/
const DECLARATION_RULES: ReadonlyArray<{ prefixes: readonly string[]; kind: SymbolKind }> = [
    { prefixes: ["entity.name.function", "entity.name.method"], kind: "function" },
    { prefixes: ["entity.name.type.class", "entity.name.class", "entity.name.type.struct", "entity.name.struct"], kind: "class" },
    {
        prefixes: [
            "entity.name.type.interface",
            "entity.name.interface",
            "entity.name.type.enum",
            "entity.name.enum",
            "entity.name.type.trait",
            "entity.name.trait",
            "entity.name.type.alias",
            "entity.name.type.declaration",
            "entity.name.type.typedef",
        ],
        kind: "type",
    },
    { prefixes: ["entity.name.namespace", "entity.name.module", "entity.name.type.namespace", "entity.name.type.module"], kind: "module" },
    { prefixes: ["entity.name.section"], kind: "heading" },
];

// Grammars reuse entity.name.* for call sites and references; those are not declarations.
const REFERENCE_MARKERS = ["call", "support.", "meta.type.annotation", "meta.return.type", "meta.type.parameters", "meta.parameters", "meta.import", "meta.export", "new.expr"];

export function classifyScopes(scopes: readonly string[]): SymbolKind | null {
    const innermost = scopes[scopes.length - 1];
    if (innermost === undefined) {
        return null;
    }
    const rule = DECLARATION_RULES.find((candidate) => candidate.prefixes.some((prefix) => innermost.startsWith(prefix)));
    if (rule === undefined) {
        return null;
    }
    const isReference = scopes.some((scope) => REFERENCE_MARKERS.some((marker) => scope.includes(marker)));
    return isReference ? null : rule.kind;
}

// Merges adjacent tokens of the same declaration (grammars sometimes split a name) into symbols.
export function extractSymbols(tokens: Iterable<ScopedToken>, lineText: (line: number) => string): DocumentSymbol[] {
    const symbols: DocumentSymbol[] = [];
    let pending: { kind: SymbolKind; line: number; start: number; end: number } | null = null;

    const flush = (): void => {
        if (pending === null) {
            return;
        }
        const name = lineText(pending.line).slice(pending.start, pending.end).trim();
        if (name.length > 0) {
            symbols.push({ name, kind: pending.kind, line: pending.line, column: pending.start });
        }
        pending = null;
    };

    for (const token of tokens) {
        const kind = classifyScopes(token.scopes);
        if (kind === null) {
            flush();
            continue;
        }
        if (pending !== null && pending.kind === kind && pending.line === token.line && pending.end === token.startIndex) {
            pending.end = token.endIndex;
            continue;
        }
        flush();
        pending = { kind, line: token.line, start: token.startIndex, end: token.endIndex };
    }
    flush();
    return symbols;
}
