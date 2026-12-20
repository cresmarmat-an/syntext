import { loadWASM, OnigScanner, OnigString } from "vscode-oniguruma";
import { parseRawGrammar, Registry, type IGrammar, type IOnigLib, type IRawTheme } from "vscode-textmate";
import { Emitter } from "../../core/emitter";
import type { ResolvedTheme } from "../../extensions/theme";

export interface GrammarSource {
    content: string;
    path: string;
}

// Where the engine gets grammars from; implemented by the extension service.
export interface GrammarProvider {
    loadRawGrammar(scopeName: string): Promise<GrammarSource | null>;
    injectionsFor(scopeName: string): string[];
}

export type WasmSource = ArrayBuffer | Response;

let onigLibrary: Promise<IOnigLib> | null = null;

// Oniguruma can be initialized once per page; later calls reuse the first load.
function loadOnigLibrary(wasm: () => Promise<WasmSource>): Promise<IOnigLib> {
    onigLibrary ??= wasm()
        .then((data) => loadWASM(data))
        .then(() => ({
            createOnigScanner: (patterns: string[]) => new OnigScanner(patterns),
            createOnigString: (text: string) => new OnigString(text),
        }));
    return onigLibrary;
}

/*
    Shared TextMate tokenizer for every editor. Grammars are compiled once per scope and
    reused across documents; switching theme or reloading extensions rebuilds the registry.
*/
export class TextMateEngine {
    private registry: Registry;
    private grammars = new Map<string, Promise<IGrammar | null>>();
    private rawTheme: IRawTheme = { settings: [] };
    private generation = 0;

    // Fired after the theme or the grammar set changed; cached tokens are stale.
    readonly onDidReset = new Emitter<void>();
    // Fired once per scope when a grammar file cannot be read or compiled.
    readonly onDidFailToLoad = new Emitter<{ scopeName: string; error: unknown }>();

    private constructor(
        private readonly onigLib: Promise<IOnigLib>,
        private provider: GrammarProvider,
    ) {
        this.registry = this.createRegistry();
    }

    static create(wasm: () => Promise<WasmSource>, provider: GrammarProvider): TextMateEngine {
        return new TextMateEngine(loadOnigLibrary(wasm), provider);
    }

    // Bumped on every reset, so async work can tell whether its grammar is still current.
    get version(): number {
        return this.generation;
    }

    get colorMap(): string[] {
        return this.registry.getColorMap();
    }

    loadGrammar(scopeName: string): Promise<IGrammar | null> {
        const cached = this.grammars.get(scopeName);
        if (cached !== undefined) {
            return cached;
        }
        const loading = this.registry.loadGrammar(scopeName).catch((error: unknown) => {
            this.onDidFailToLoad.emit({ scopeName, error });
            return null;
        });
        this.grammars.set(scopeName, loading);
        return loading;
    }

    setTheme(theme: ResolvedTheme): void {
        const defaults: IRawTheme["settings"][number] = {
            settings: {
                foreground: theme.colors["editor.foreground"] ?? (theme.kind === "dark" ? "#d4d4d4" : "#1f1f1f"),
                background: theme.colors["editor.background"] ?? (theme.kind === "dark" ? "#161a20" : "#fdfdfe"),
            },
        };
        this.rawTheme = { name: theme.label, settings: [defaults, ...theme.tokenColors] };
        this.registry.setTheme(this.rawTheme);
        this.reset(false);
    }

    setProvider(provider: GrammarProvider): void {
        this.provider = provider;
        this.reset(true);
    }

    private reset(newRegistry: boolean): void {
        if (newRegistry) {
            this.registry = this.createRegistry();
        }
        this.grammars = new Map();
        this.generation++;
        this.onDidReset.emit();
    }

    private createRegistry(): Registry {
        return new Registry({
            onigLib: this.onigLib,
            theme: this.rawTheme,
            loadGrammar: async (scopeName) => {
                const source = await this.provider.loadRawGrammar(scopeName);
                return source === null ? null : parseRawGrammar(source.content, source.path);
            },
            getInjections: (scopeName) => this.provider.injectionsFor(scopeName),
        });
    }
}
