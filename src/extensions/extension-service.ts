import { Emitter } from "../core/emitter";
import type { ExtensionBackend, InstalledExtensionRecord } from "../platform/backend";
import { loadBuiltinPackages } from "./builtin-packages";
import { parseManifest, type CommandContribution, type ExtensionManifest, type IconThemeContribution, type KeybindingContribution, type ThemeContribution } from "./contributions";
import { loadIconTheme, type ResolvedIconTheme } from "./icon-theme";
import { EMPTY_LANGUAGE_CONFIGURATION, parseLanguageConfiguration, type LanguageConfiguration } from "./language-configuration";
import { LanguageRegistry } from "./language-registry";
import { resolvePackagePath, type ExtensionPackage } from "./package";
import { parseSnippetFile, type SnippetDefinition } from "./snippets";
import { loadTheme, type ResolvedTheme } from "./theme";

export interface ExtensionSummary {
    manifest: ExtensionManifest;
    builtin: boolean;
    enabled: boolean;
}

export interface ContributedTheme {
    extensionId: string;
    contribution: ThemeContribution;
}

export interface ContributedIconTheme {
    extensionId: string;
    contribution: IconThemeContribution;
}

export interface ContributedCommand extends CommandContribution {
    extensionId: string;
}

export interface ContributedKeybinding extends KeybindingContribution {
    extensionId: string;
}

export interface RawGrammarSource {
    content: string;
    // File name, so the parser can tell plist (.tmLanguage) from JSON.
    path: string;
}

export interface ExtensionLoadError {
    extensionId: string;
    message: string;
}

/*
    Owns every extension package (built-in and installed) and the registries built from
    their contributions. Rebuilt whenever an extension is installed, removed or toggled.
    Built-ins are always enabled; installed extensions load after them and win conflicts.
*/
export class ExtensionService {
    private readonly builtins: ExtensionPackage[];
    private installed: ExtensionPackage[] = [];
    private readonly disabled: Set<string>;
    private languageRegistry = new LanguageRegistry();
    private readonly configurationCache = new Map<string, Promise<LanguageConfiguration>>();
    private readonly snippetCache = new Map<string, Promise<SnippetDefinition[]>>();
    private loadErrors: ExtensionLoadError[] = [];

    readonly onDidChange = new Emitter<void>();
    // A contributed file that failed to load and was skipped, as a sentence for the user.
    readonly onDidSkipFile = new Emitter<string>();

    constructor(
        private readonly backend: ExtensionBackend,
        disabledIds: readonly string[],
        private readonly persistDisabled: (ids: string[]) => void,
    ) {
        this.builtins = loadBuiltinPackages();
        this.disabled = new Set(disabledIds);
        this.rebuild();
    }

    get languages(): LanguageRegistry {
        return this.languageRegistry;
    }

    get errors(): readonly ExtensionLoadError[] {
        return this.loadErrors;
    }

    get canInstallFolder(): boolean {
        return this.backend.canInstallFolder;
    }

    async loadInstalled(): Promise<void> {
        const records = await this.backend.list();
        const errors: ExtensionLoadError[] = [];
        const installed: ExtensionPackage[] = [];
        for (const record of records) {
            try {
                installed.push(this.toPackage(record));
            } catch (error: unknown) {
                errors.push({ extensionId: record.id, message: errorMessage(error) });
            }
        }
        this.installed = installed;
        this.loadErrors = errors;
        this.rebuild();
    }

    summaries(): ExtensionSummary[] {
        return this.allPackages().map((pkg) => ({ manifest: pkg.manifest, builtin: pkg.builtin, enabled: this.isEnabled(pkg) }));
    }

    setEnabled(extensionId: string, enabled: boolean): void {
        if (enabled) {
            this.disabled.delete(extensionId);
        } else {
            this.disabled.add(extensionId);
        }
        this.persistDisabled([...this.disabled]);
        this.rebuild();
    }

    async installZip(bytes: Uint8Array): Promise<ExtensionManifest> {
        const record = await this.backend.installZip(bytes);
        return this.afterInstall(record);
    }

    async installFolder(path: string): Promise<ExtensionManifest> {
        const record = await this.backend.installFolder(path);
        return this.afterInstall(record);
    }

    pickExtensionFolder(): Promise<string | null> {
        return this.backend.pickFolder();
    }

    async uninstall(extensionId: string): Promise<void> {
        await this.backend.uninstall(extensionId);
        this.disabled.delete(extensionId);
        this.persistDisabled([...this.disabled]);
        await this.loadInstalled();
    }

    themes(): ContributedTheme[] {
        return this.enabledPackages().flatMap((pkg) => pkg.manifest.contributes.themes.map((contribution) => ({ extensionId: pkg.manifest.id, contribution })));
    }

    iconThemes(): ContributedIconTheme[] {
        return this.enabledPackages().flatMap((pkg) =>
            pkg.manifest.contributes.iconThemes.map((contribution) => ({ extensionId: pkg.manifest.id, contribution })),
        );
    }

    commands(): ContributedCommand[] {
        return this.enabledPackages().flatMap((pkg) => pkg.manifest.contributes.commands.map((command) => ({ ...command, extensionId: pkg.manifest.id })));
    }

    keybindings(): ContributedKeybinding[] {
        return this.enabledPackages().flatMap((pkg) =>
            pkg.manifest.contributes.keybindings.map((binding) => ({ ...binding, extensionId: pkg.manifest.id })),
        );
    }

    async loadTheme(themeId: string): Promise<ResolvedTheme | null> {
        const found = this.findContribution(themeId, (pkg) => pkg.manifest.contributes.themes);
        return found === null ? null : loadTheme(found.pkg, found.contribution);
    }

    async loadIconTheme(themeId: string): Promise<ResolvedIconTheme | null> {
        const found = this.findContribution(themeId, (pkg) => pkg.manifest.contributes.iconThemes);
        return found === null ? null : loadIconTheme(found.pkg, found.contribution);
    }

    // Source of an extension's "main" script, for the sandboxed extension host.
    async readMainScript(extensionId: string): Promise<{ manifest: ExtensionManifest; code: string }> {
        const pkg = this.enabledPackages().find((candidate) => candidate.manifest.id === extensionId);
        if (pkg === undefined || pkg.manifest.main === null) {
            throw new Error(`Extension ${extensionId} has no script to run.`);
        }
        return { manifest: pkg.manifest, code: await pkg.readFile(resolvePackagePath("", pkg.manifest.main)) };
    }

    async loadRawGrammar(scopeName: string): Promise<RawGrammarSource | null> {
        const grammar = this.languageRegistry.grammarForScope(scopeName);
        const pkg = grammar === undefined ? undefined : this.findPackage(grammar.extensionId);
        if (grammar === undefined || pkg === undefined) {
            return null;
        }
        const path = resolvePackagePath("", grammar.path);
        return { content: await pkg.readFile(path), path };
    }

    languageConfiguration(languageId: string): Promise<LanguageConfiguration> {
        return cached(this.configurationCache, languageId, () => this.readLanguageConfiguration(languageId));
    }

    snippets(languageId: string): Promise<SnippetDefinition[]> {
        return cached(this.snippetCache, languageId, () => this.readSnippets(languageId));
    }

    private async afterInstall(record: InstalledExtensionRecord): Promise<ExtensionManifest> {
        await this.loadInstalled();
        const pkg = this.installed.find((candidate) => candidate.manifest.id === record.id);
        if (pkg === undefined) {
            const failure = this.loadErrors.find((error) => error.extensionId === record.id);
            throw new Error(failure?.message ?? `Extension ${record.id} was installed but could not be loaded.`);
        }
        return pkg.manifest;
    }

    private rebuild(): void {
        const registry = new LanguageRegistry();
        for (const pkg of this.enabledPackages()) {
            for (const language of pkg.manifest.contributes.languages) {
                registry.registerLanguage(pkg.manifest.id, language);
            }
            for (const grammar of pkg.manifest.contributes.grammars) {
                registry.registerGrammar(pkg.manifest.id, grammar);
            }
        }
        this.languageRegistry = registry;
        this.configurationCache.clear();
        this.snippetCache.clear();
        this.onDidChange.emit();
    }

    private async readLanguageConfiguration(languageId: string): Promise<LanguageConfiguration> {
        const source = this.languageRegistry.getLanguage(languageId)?.configuration ?? null;
        const pkg = source === null ? undefined : this.findPackage(source.extensionId);
        if (source === null || pkg === undefined) {
            return EMPTY_LANGUAGE_CONFIGURATION;
        }
        try {
            return parseLanguageConfiguration(await pkg.readFile(resolvePackagePath("", source.path)));
        } catch (error: unknown) {
            this.onDidSkipFile.emit(`Skipped the language configuration for ${languageId}: ${errorMessage(error)}`);
            return EMPTY_LANGUAGE_CONFIGURATION;
        }
    }

    private async readSnippets(languageId: string): Promise<SnippetDefinition[]> {
        const definitions: SnippetDefinition[] = [];
        for (const pkg of this.enabledPackages()) {
            for (const contribution of pkg.manifest.contributes.snippets) {
                if (contribution.language !== languageId) {
                    continue;
                }
                try {
                    definitions.push(...parseSnippetFile(await pkg.readFile(resolvePackagePath("", contribution.path))));
                } catch (error: unknown) {
                    this.onDidSkipFile.emit(`Skipped snippets from ${pkg.manifest.id}: ${errorMessage(error)}`);
                }
            }
        }
        return definitions;
    }

    private toPackage(record: InstalledExtensionRecord): ExtensionPackage {
        const manifest = parseManifest(JSON.parse(record.manifest));
        if (manifest.id !== record.id) {
            throw new Error(`Folder ${record.id} holds extension ${manifest.id}; reinstall it.`);
        }
        if (this.builtins.some((pkg) => pkg.manifest.id === manifest.id)) {
            throw new Error(`${manifest.id} is the id of a built-in extension; pick another id.`);
        }
        return { manifest, builtin: false, readFile: (relativePath) => this.backend.readFile(record.id, relativePath) };
    }

    private findContribution<T extends { id: string }>(id: string, list: (pkg: ExtensionPackage) => T[]): { pkg: ExtensionPackage; contribution: T } | null {
        for (const pkg of this.enabledPackages()) {
            const contribution = list(pkg).find((candidate) => candidate.id === id);
            if (contribution !== undefined) {
                return { pkg, contribution };
            }
        }
        return null;
    }

    private allPackages(): ExtensionPackage[] {
        return [...this.builtins, ...this.installed];
    }

    private isEnabled(pkg: ExtensionPackage): boolean {
        return pkg.builtin || !this.disabled.has(pkg.manifest.id);
    }

    private enabledPackages(): ExtensionPackage[] {
        return this.allPackages().filter((pkg) => this.isEnabled(pkg));
    }

    private findPackage(extensionId: string): ExtensionPackage | undefined {
        return this.allPackages().find((pkg) => pkg.manifest.id === extensionId);
    }
}

function cached<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
    const existing = cache.get(key);
    if (existing !== undefined) {
        return existing;
    }
    const loading = load();
    cache.set(key, loading);
    return loading;
}

export function errorMessage(error: unknown): string {
    if (error instanceof Error) {
        return error.message;
    }
    return typeof error === "string" ? error : JSON.stringify(error);
}
