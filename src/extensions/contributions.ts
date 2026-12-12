/*
    Syntext extension manifest (extension.json), API version 1.
    The full schema is documented in docs/extensions.md. Grammars, themes, icon themes,
    snippets and language configuration are data files. Optional JavaScript ("main") runs
    in a sandboxed worker and can only provide the commands listed under "commands".
*/

export const SUPPORTED_API_VERSION = 1;
export const MANIFEST_FILE_NAME = "extension.json";

export interface LanguageContribution {
    id: string;
    aliases: string[];
    extensions: string[];
    filenames: string[];
    firstLine: string | null;
    // Path of the language configuration file, relative to the extension root.
    configuration: string | null;
}

export interface GrammarContribution {
    language: string | null;
    scopeName: string;
    path: string;
    embeddedLanguages: Record<string, string>;
    injectTo: string[];
}

export interface ThemeContribution {
    id: string;
    label: string;
    uiTheme: "dark" | "light";
    path: string;
}

export interface IconThemeContribution {
    id: string;
    label: string;
    path: string;
}

export interface SnippetContribution {
    language: string;
    path: string;
}

export interface CommandContribution {
    command: string;
    title: string;
}

export interface KeybindingContribution {
    command: string;
    // e.g. "ctrl+alt+u"; see core/keybinding.ts for the format.
    key: string;
}

export interface ExtensionContributions {
    languages: LanguageContribution[];
    grammars: GrammarContribution[];
    themes: ThemeContribution[];
    iconThemes: IconThemeContribution[];
    snippets: SnippetContribution[];
    commands: CommandContribution[];
    keybindings: KeybindingContribution[];
}

export interface ExtensionManifest {
    id: string;
    displayName: string;
    description: string;
    version: string;
    apiVersion: number;
    // Script run in the extension worker, relative to the extension root.
    main: string | null;
    contributes: ExtensionContributions;
}

export class ManifestError extends Error {
    override readonly name = "ManifestError";

    constructor(readonly problems: string[]) {
        super(`Invalid ${MANIFEST_FILE_NAME}: ${problems.join(" ")}`);
    }
}

const EXTENSION_ID_PATTERN = /^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

type JsonObject = Record<string, unknown>;

class ManifestReader {
    readonly problems: string[] = [];

    requireString(source: JsonObject, key: string, where: string): string {
        const value = source[key];
        if (typeof value === "string" && value.trim().length > 0) {
            return value;
        }
        this.problems.push(`${where}: "${key}" must be a non-empty string.`);
        return "";
    }

    optionalString(source: JsonObject, key: string, where: string): string | null {
        const value = source[key];
        if (value === undefined) {
            return null;
        }
        if (typeof value === "string") {
            return value;
        }
        this.problems.push(`${where}: "${key}" must be a string.`);
        return null;
    }

    stringArray(source: JsonObject, key: string, where: string): string[] {
        const value = source[key];
        if (value === undefined) {
            return [];
        }
        if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
            return value as string[];
        }
        this.problems.push(`${where}: "${key}" must be an array of strings.`);
        return [];
    }

    objectList(source: JsonObject, key: string, where: string): Array<{ item: JsonObject; where: string }> {
        const value = source[key];
        if (value === undefined) {
            return [];
        }
        if (!Array.isArray(value)) {
            this.problems.push(`${where}: "${key}" must be an array.`);
            return [];
        }
        const items: Array<{ item: JsonObject; where: string }> = [];
        value.forEach((item, index) => {
            const itemWhere = `${where}.${key}[${index}]`;
            if (isObject(item)) {
                items.push({ item, where: itemWhere });
            } else {
                this.problems.push(`${itemWhere} must be an object.`);
            }
        });
        return items;
    }
}

function isObject(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseManifest(raw: unknown): ExtensionManifest {
    if (!isObject(raw)) {
        throw new ManifestError(["The file must contain a JSON object."]);
    }
    const reader = new ManifestReader();
    const id = reader.requireString(raw, "id", "manifest");
    if (id.length > 0 && !EXTENSION_ID_PATTERN.test(id)) {
        reader.problems.push(`manifest: "id" must look like "publisher.name" using lowercase letters, digits and dashes.`);
    }
    const version = reader.requireString(raw, "version", "manifest");
    if (version.length > 0 && !VERSION_PATTERN.test(version)) {
        reader.problems.push(`manifest: "version" must be a semantic version such as "1.0.0".`);
    }
    const apiVersion = raw["apiVersion"];
    if (apiVersion !== SUPPORTED_API_VERSION) {
        reader.problems.push(`manifest: "apiVersion" must be ${SUPPORTED_API_VERSION}.`);
    }

    const contributes = isObject(raw["contributes"]) ? raw["contributes"] : {};
    const where = "contributes";
    const manifest: ExtensionManifest = {
        id,
        displayName: reader.optionalString(raw, "displayName", "manifest") ?? id,
        description: reader.optionalString(raw, "description", "manifest") ?? "",
        version,
        apiVersion: SUPPORTED_API_VERSION,
        main: reader.optionalString(raw, "main", "manifest"),
        contributes: {
            languages: reader.objectList(contributes, "languages", where).map(({ item, where: at }) => ({
                id: reader.requireString(item, "id", at),
                aliases: reader.stringArray(item, "aliases", at),
                extensions: reader.stringArray(item, "extensions", at).map((extension) => extension.toLowerCase()),
                filenames: reader.stringArray(item, "filenames", at),
                firstLine: reader.optionalString(item, "firstLine", at),
                configuration: reader.optionalString(item, "configuration", at),
            })),
            grammars: reader.objectList(contributes, "grammars", where).map(({ item, where: at }) => ({
                language: reader.optionalString(item, "language", at),
                scopeName: reader.requireString(item, "scopeName", at),
                path: reader.requireString(item, "path", at),
                embeddedLanguages: stringRecord(item["embeddedLanguages"]),
                injectTo: reader.stringArray(item, "injectTo", at),
            })),
            themes: reader.objectList(contributes, "themes", where).map(({ item, where: at }) => ({
                id: reader.requireString(item, "id", at),
                label: reader.requireString(item, "label", at),
                uiTheme: item["uiTheme"] === "light" ? "light" : "dark",
                path: reader.requireString(item, "path", at),
            })),
            iconThemes: reader.objectList(contributes, "iconThemes", where).map(({ item, where: at }) => ({
                id: reader.requireString(item, "id", at),
                label: reader.requireString(item, "label", at),
                path: reader.requireString(item, "path", at),
            })),
            snippets: reader.objectList(contributes, "snippets", where).map(({ item, where: at }) => ({
                language: reader.requireString(item, "language", at),
                path: reader.requireString(item, "path", at),
            })),
            commands: reader.objectList(contributes, "commands", where).map(({ item, where: at }) => ({
                command: reader.requireString(item, "command", at),
                title: reader.requireString(item, "title", at),
            })),
            keybindings: reader.objectList(contributes, "keybindings", where).map(({ item, where: at }) => ({
                command: reader.requireString(item, "command", at),
                key: reader.requireString(item, "key", at),
            })),
        },
    };

    validateCommands(manifest, reader.problems);
    if (reader.problems.length > 0) {
        throw new ManifestError(reader.problems);
    }
    return manifest;
}

// Commands must be namespaced by the extension id so two extensions cannot collide.
function validateCommands(manifest: ExtensionManifest, problems: string[]): void {
    const declared = new Set<string>();
    for (const command of manifest.contributes.commands) {
        if (command.command.length > 0 && !command.command.startsWith(`${manifest.id}.`)) {
            problems.push(`contributes.commands: "${command.command}" must start with "${manifest.id}.".`);
        }
        declared.add(command.command);
    }
    if (manifest.contributes.commands.length > 0 && manifest.main === null) {
        problems.push(`manifest: "main" is required when the extension contributes commands.`);
    }
    for (const binding of manifest.contributes.keybindings) {
        if (binding.command.length > 0 && !declared.has(binding.command)) {
            problems.push(`contributes.keybindings: "${binding.command}" is not listed under contributes.commands.`);
        }
    }
}

function stringRecord(value: unknown): Record<string, string> {
    const result: Record<string, string> = {};
    if (isObject(value)) {
        for (const [key, entry] of Object.entries(value)) {
            if (typeof entry === "string") {
                result[key] = entry;
            }
        }
    }
    return result;
}
