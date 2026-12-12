import { parseRawGrammar } from "vscode-textmate";
import { parseJsonc } from "../core/jsonc";
import type { ThemeContribution } from "./contributions";
import { packageDirname, resolvePackagePath, type ExtensionPackage } from "./package";

export interface TokenColorRule {
    scope?: string | string[];
    settings: { foreground?: string; background?: string; fontStyle?: string };
}

export interface ResolvedTheme {
    id: string;
    label: string;
    kind: "dark" | "light";
    // Workbench colors from the theme file, e.g. "editor.background".
    colors: Record<string, string>;
    tokenColors: TokenColorRule[];
}

const MAX_INCLUDE_DEPTH = 5;

/*
    Loads a color theme (VS Code theme JSON layout), following "include" chains and
    "tokenColors" that point to a separate .json or .tmTheme file.
*/
export async function loadTheme(pkg: ExtensionPackage, contribution: ThemeContribution): Promise<ResolvedTheme> {
    const resolved = await loadThemeFile(pkg, resolvePackagePath("", contribution.path), 0);
    return {
        id: contribution.id,
        label: contribution.label,
        kind: contribution.uiTheme,
        colors: resolved.colors,
        tokenColors: resolved.tokenColors,
    };
}

async function loadThemeFile(pkg: ExtensionPackage, path: string, depth: number): Promise<Pick<ResolvedTheme, "colors" | "tokenColors">> {
    if (depth > MAX_INCLUDE_DEPTH) {
        throw new Error(`Theme include chain is deeper than ${MAX_INCLUDE_DEPTH} files.`);
    }
    const text = await pkg.readFile(path);
    if (path.toLowerCase().endsWith(".tmtheme")) {
        return { colors: {}, tokenColors: tmThemeRules(text, path) };
    }
    const raw = asRecord(parseJsonc(text));
    const directory = packageDirname(path);

    let base: Pick<ResolvedTheme, "colors" | "tokenColors"> = { colors: {}, tokenColors: [] };
    if (typeof raw["include"] === "string") {
        base = await loadThemeFile(pkg, resolvePackagePath(directory, raw["include"]), depth + 1);
    }

    const colors = { ...base.colors, ...stringRecord(raw["colors"]) };
    let ownRules: TokenColorRule[] = [];
    const tokenColors = raw["tokenColors"];
    if (typeof tokenColors === "string") {
        const tokenPath = resolvePackagePath(directory, tokenColors);
        const tokenText = await pkg.readFile(tokenPath);
        ownRules = tokenPath.toLowerCase().endsWith(".tmtheme") ? tmThemeRules(tokenText, tokenPath) : toRules(asRecord(parseJsonc(tokenText))["settings"] ?? parseJsonc(tokenText));
    } else {
        ownRules = toRules(tokenColors);
    }
    return { colors, tokenColors: [...base.tokenColors, ...ownRules] };
}

// .tmTheme files are property lists; vscode-textmate's plist reader parses them.
function tmThemeRules(text: string, path: string): TokenColorRule[] {
    const parsed = parseRawGrammar(text, path) as unknown as Record<string, unknown>;
    return toRules(parsed["settings"]);
}

function toRules(value: unknown): TokenColorRule[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const rules: TokenColorRule[] = [];
    for (const entry of value) {
        const record = asRecord(entry);
        const settings = asRecord(record["settings"]);
        const rule: TokenColorRule = { settings: {} };
        if (typeof settings["foreground"] === "string") {
            rule.settings.foreground = settings["foreground"];
        }
        if (typeof settings["background"] === "string") {
            rule.settings.background = settings["background"];
        }
        if (typeof settings["fontStyle"] === "string") {
            rule.settings.fontStyle = settings["fontStyle"];
        }
        const scope = record["scope"];
        if (typeof scope === "string") {
            rule.scope = scope;
        } else if (Array.isArray(scope)) {
            rule.scope = scope.filter((item): item is string => typeof item === "string");
        }
        rules.push(rule);
    }
    return rules;
}

function asRecord(value: unknown): Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function stringRecord(value: unknown): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, entry] of Object.entries(asRecord(value))) {
        if (typeof entry === "string") {
            result[key] = entry;
        }
    }
    return result;
}
