import { parseJsonc } from "../core/jsonc";

export interface SnippetDefinition {
    label: string;
    prefixes: string[];
    // Body in VS Code snippet syntax, lines joined with "\n".
    body: string;
    description: string;
}

// Reads a VS Code snippets file: { "Name": { "prefix": ..., "body": ..., "description": ... } }.
export function parseSnippetFile(text: string): SnippetDefinition[] {
    const raw = parseJsonc(text);
    if (typeof raw !== "object" || raw === null) {
        return [];
    }
    const definitions: SnippetDefinition[] = [];
    for (const [label, value] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof value !== "object" || value === null) {
            continue;
        }
        const entry = value as Record<string, unknown>;
        const prefixes = toStrings(entry["prefix"]);
        const bodyLines = toStrings(entry["body"]);
        if (prefixes.length === 0 || bodyLines.length === 0) {
            continue;
        }
        const description = typeof entry["description"] === "string" ? entry["description"] : label;
        definitions.push({ label, prefixes, body: bodyLines.join("\n"), description });
    }
    return definitions;
}

function toStrings(value: unknown): string[] {
    if (typeof value === "string") {
        return [value];
    }
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}
