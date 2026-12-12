import { parseJsonc } from "../core/jsonc";
import type { IconThemeContribution } from "./contributions";
import { packageDirname, resolvePackagePath, type ExtensionPackage } from "./package";

/*
    File icon themes use VS Code's icon theme layout, limited to SVG icons:
    iconDefinitions maps an id to { "iconPath": "./icons/x.svg" }, and file, folder,
    folderExpanded, fileExtensions, fileNames and languageIds map files to those ids.
*/

export interface ResolvedIconTheme {
    id: string;
    label: string;
    // Icon id to data URI.
    icons: Map<string, string>;
    file: string | null;
    folder: string | null;
    folderExpanded: string | null;
    fileExtensions: Map<string, string>;
    fileNames: Map<string, string>;
    languageIds: Map<string, string>;
}

const MAX_ICON_BYTES = 64 * 1024;

export async function loadIconTheme(pkg: ExtensionPackage, contribution: IconThemeContribution): Promise<ResolvedIconTheme> {
    const themePath = resolvePackagePath("", contribution.path);
    const raw = asRecord(parseJsonc(await pkg.readFile(themePath)));
    const directory = packageDirname(themePath);

    const icons = new Map<string, string>();
    for (const [iconId, definition] of Object.entries(asRecord(raw["iconDefinitions"]))) {
        const iconPath = asRecord(definition)["iconPath"];
        if (typeof iconPath !== "string" || !iconPath.toLowerCase().endsWith(".svg")) {
            continue;
        }
        const svg = await pkg.readFile(resolvePackagePath(directory, iconPath));
        if (svg.length <= MAX_ICON_BYTES) {
            icons.set(iconId, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
        }
    }

    return {
        id: contribution.id,
        label: contribution.label,
        icons,
        file: optionalString(raw["file"]),
        folder: optionalString(raw["folder"]),
        folderExpanded: optionalString(raw["folderExpanded"]),
        fileExtensions: lowerCaseKeys(raw["fileExtensions"]),
        fileNames: lowerCaseKeys(raw["fileNames"]),
        languageIds: stringMap(raw["languageIds"]),
    };
}

// Picks the icon for a file: exact name, then the longest matching extension, then language.
export function iconForFile(theme: ResolvedIconTheme, name: string, languageId: string): string | null {
    const lower = name.toLowerCase();
    const byName = theme.fileNames.get(lower);
    if (byName !== undefined) {
        return theme.icons.get(byName) ?? null;
    }
    const parts = lower.split(".");
    for (let index = 1; index < parts.length; index++) {
        const iconId = theme.fileExtensions.get(parts.slice(index).join("."));
        if (iconId !== undefined) {
            return theme.icons.get(iconId) ?? null;
        }
    }
    const byLanguage = theme.languageIds.get(languageId) ?? theme.file;
    return byLanguage !== null ? (theme.icons.get(byLanguage) ?? null) : null;
}

export function iconForFolder(theme: ResolvedIconTheme, expanded: boolean): string | null {
    const iconId = expanded ? (theme.folderExpanded ?? theme.folder) : theme.folder;
    return iconId !== null ? (theme.icons.get(iconId) ?? null) : null;
}

function asRecord(value: unknown): Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function optionalString(value: unknown): string | null {
    return typeof value === "string" ? value : null;
}

function stringMap(value: unknown): Map<string, string> {
    const result = new Map<string, string>();
    for (const [key, entry] of Object.entries(asRecord(value))) {
        if (typeof entry === "string") {
            result.set(key, entry);
        }
    }
    return result;
}

function lowerCaseKeys(value: unknown): Map<string, string> {
    return new Map([...stringMap(value)].map(([key, entry]) => [key.toLowerCase(), entry]));
}
