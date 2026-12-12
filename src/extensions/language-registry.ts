import { basename } from "../core/paths";
import type { GrammarContribution, LanguageContribution } from "./contributions";

export interface RegisteredLanguage {
    id: string;
    displayName: string;
    extensions: string[];
    filenames: string[];
    firstLine: RegExp | null;
    // Extension that provides the language configuration, and its relative path.
    configuration: { extensionId: string; path: string } | null;
}

export interface RegisteredGrammar extends GrammarContribution {
    extensionId: string;
}

export const PLAIN_TEXT_LANGUAGE_ID = "plaintext";

/*
    Merges language and grammar contributions from every enabled extension.
    Later registrations win on conflicts, so installed extensions override built-ins.
*/
export class LanguageRegistry {
    private readonly languages = new Map<string, RegisteredLanguage>();
    private readonly grammarsByScope = new Map<string, RegisteredGrammar>();
    private readonly grammarScopeByLanguage = new Map<string, string>();
    private readonly injections = new Map<string, string[]>();

    registerLanguage(extensionId: string, contribution: LanguageContribution): void {
        const existing = this.languages.get(contribution.id);
        const merged: RegisteredLanguage = {
            id: contribution.id,
            displayName: contribution.aliases[0] ?? existing?.displayName ?? contribution.id,
            extensions: unique([...(existing?.extensions ?? []), ...contribution.extensions]),
            filenames: unique([...(existing?.filenames ?? []), ...contribution.filenames]),
            firstLine: compileFirstLine(contribution.firstLine) ?? existing?.firstLine ?? null,
            configuration: contribution.configuration !== null ? { extensionId, path: contribution.configuration } : (existing?.configuration ?? null),
        };
        this.languages.set(contribution.id, merged);
    }

    registerGrammar(extensionId: string, contribution: GrammarContribution): void {
        this.grammarsByScope.set(contribution.scopeName, { ...contribution, extensionId });
        if (contribution.language !== null) {
            this.grammarScopeByLanguage.set(contribution.language, contribution.scopeName);
        }
        for (const target of contribution.injectTo) {
            const list = this.injections.get(target) ?? [];
            if (!list.includes(contribution.scopeName)) {
                list.push(contribution.scopeName);
            }
            this.injections.set(target, list);
        }
    }

    getLanguage(id: string): RegisteredLanguage | undefined {
        return this.languages.get(id);
    }

    allLanguages(): RegisteredLanguage[] {
        return [...this.languages.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
    }

    grammarForScope(scopeName: string): RegisteredGrammar | undefined {
        return this.grammarsByScope.get(scopeName);
    }

    grammarScopeForLanguage(languageId: string): string | undefined {
        return this.grammarScopeByLanguage.get(languageId);
    }

    injectionsFor(scopeName: string): string[] {
        return this.injections.get(scopeName) ?? [];
    }

    // Resolves a file to a language: exact file name first, then the longest extension, then first line.
    detectLanguage(path: string, firstLine: string): string {
        const name = basename(path);
        const lowerName = name.toLowerCase();
        let best: { id: string; length: number } | null = null;

        for (const language of this.languages.values()) {
            if (language.filenames.some((filename) => filename === name || filename.toLowerCase() === lowerName)) {
                return language.id;
            }
            for (const extension of language.extensions) {
                if (lowerName.endsWith(extension) && (best === null || extension.length > best.length)) {
                    best = { id: language.id, length: extension.length };
                }
            }
        }
        if (best !== null) {
            return best.id;
        }
        for (const language of this.languages.values()) {
            if (language.firstLine?.test(firstLine) === true) {
                return language.id;
            }
        }
        return PLAIN_TEXT_LANGUAGE_ID;
    }
}

function unique(values: string[]): string[] {
    return [...new Set(values)];
}

function compileFirstLine(pattern: string | null): RegExp | null {
    if (pattern === null) {
        return null;
    }
    try {
        return new RegExp(pattern);
    } catch {
        // Oniguruma-only syntax that JavaScript cannot compile: skip first-line detection.
        return null;
    }
}
