import type { DocumentSymbol } from "../core/symbols";
import type { ExtensionService } from "../extensions/extension-service";
import type { DocumentSession } from "../workspace/document-session";
import type { TextMateEngine } from "./textmate/engine";
import { scanSymbols } from "./symbol-scanner";

interface CachedSymbols {
    version: number;
    engineVersion: number;
    symbols: Promise<DocumentSymbol[]>;
}

// Outline symbols per open document, recomputed only when the text or grammars changed.
export class SymbolService {
    private readonly cache = new WeakMap<DocumentSession, CachedSymbols>();

    constructor(
        private readonly engine: TextMateEngine,
        private readonly extensions: ExtensionService,
    ) {}

    symbolsFor(session: DocumentSession): Promise<DocumentSymbol[]> {
        const cached = this.cache.get(session);
        if (cached !== undefined && cached.version === session.version && cached.engineVersion === this.engine.version) {
            return cached.symbols;
        }
        const version = session.version;
        const engineVersion = this.engine.version;
        const lines = session.doc.toJSON();
        const symbols = this.scan(session.languageId, lines, () => session.version !== version || this.engine.version !== engineVersion).then(
            (result) => result ?? [],
        );
        this.cache.set(session, { version, engineVersion, symbols });
        return symbols;
    }

    // For files that are not open, e.g. while looking for a definition across the workspace.
    async symbolsForText(languageId: string, text: string): Promise<DocumentSymbol[]> {
        return (await this.scan(languageId, text.split(/\r\n?|\n/), () => false)) ?? [];
    }

    private async scan(languageId: string, lines: readonly string[], isCancelled: () => boolean): Promise<DocumentSymbol[] | null> {
        const scope = this.extensions.languages.grammarScopeForLanguage(languageId);
        if (scope === undefined) {
            return [];
        }
        const grammar = await this.engine.loadGrammar(scope);
        return grammar === null ? [] : scanSymbols(grammar, lines, isCancelled);
    }
}
