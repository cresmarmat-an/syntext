import type { DocumentSymbol } from "../core/symbols";
import type { ExtensionService } from "../extensions/extension-service";
import type { WorkspaceBackend } from "../platform/backend";
import type { DocumentManager } from "../workspace/document-manager";
import type { DocumentSession } from "../workspace/document-session";
import type { SymbolService } from "./symbol-service";

export interface DefinitionLocation {
    path: string;
    line: number;
    column: number;
}

export interface DefinitionSources {
    documents: DocumentManager;
    symbols: SymbolService;
    extensions: ExtensionService;
    workspace: WorkspaceBackend;
}

// Files outside the open editors that are scanned when looking for a definition.
const MAX_FILES_SCANNED = 15;
const MAX_SEARCH_MATCHES = 300;

/*
    Go to Definition without a language server: the name is looked up among declarations the
    grammars mark (functions, classes, types) in the current file, then other open files, then
    files in the workspace that mention the name.
*/
export async function findDefinition(name: string, origin: DocumentSession, sources: DefinitionSources): Promise<DefinitionLocation | null> {
    const openSessions = [origin, ...sources.documents.all().filter((session) => session !== origin)];
    for (const session of openSessions) {
        const symbol = pickDeclaration(await sources.symbols.symbolsFor(session), name);
        if (symbol !== null) {
            return { path: session.path, line: symbol.line, column: symbol.column };
        }
    }

    const result = await sources.workspace.search({ query: name, isRegex: false, matchCase: true, wholeWord: true }, MAX_SEARCH_MATCHES);
    const openPaths = new Set(openSessions.map((session) => session.path));
    const candidates = result.files.map((file) => file.path).filter((path) => !openPaths.has(path));
    for (const path of candidates.slice(0, MAX_FILES_SCANNED)) {
        const text = await sources.workspace.readFile(path).catch(() => null);
        if (text === null) {
            continue;
        }
        const languageId = sources.extensions.languages.detectLanguage(path, text.slice(0, text.indexOf("\n") < 0 ? text.length : text.indexOf("\n")));
        const symbol = pickDeclaration(await sources.symbols.symbolsForText(languageId, text), name);
        if (symbol !== null) {
            return { path, line: symbol.line, column: symbol.column };
        }
    }
    return null;
}

function pickDeclaration(symbols: readonly DocumentSymbol[], name: string): DocumentSymbol | null {
    return symbols.find((symbol) => symbol.name === name) ?? null;
}
