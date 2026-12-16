import { extname } from "../core/paths";

/*
    Text formats that have a rendered view beside the editor. Markdown, HTML and JSON follow
    the file's language mode, so a file switched to Markdown by hand previews as Markdown;
    SVG and table files go by extension because their language modes (XML, plain text) also
    cover files that have nothing to draw.
*/
export type PreviewKind = "markdown" | "html" | "svg" | "csv" | "tsv" | "json";

const BY_LANGUAGE: Readonly<Record<string, PreviewKind>> = {
    markdown: "markdown",
    html: "html",
    json: "json",
    jsonc: "json",
};

const BY_EXTENSION: Readonly<Record<string, PreviewKind>> = {
    md: "markdown",
    markdown: "markdown",
    mdown: "markdown",
    mkd: "markdown",
    html: "html",
    htm: "html",
    xhtml: "html",
    svg: "svg",
    csv: "csv",
    tsv: "tsv",
    tab: "tsv",
    json: "json",
    jsonc: "json",
    geojson: "json",
    webmanifest: "json",
};

export function previewKindFor(path: string, languageId: string): PreviewKind | null {
    const byExtension = BY_EXTENSION[extname(path).slice(1).toLowerCase()];
    if (byExtension === "svg" || byExtension === "csv" || byExtension === "tsv") {
        return byExtension;
    }
    return BY_LANGUAGE[languageId] ?? byExtension ?? null;
}

// The name shown on the preview's toolbar.
export function previewTitle(kind: PreviewKind): string {
    switch (kind) {
        case "markdown":
            return "Markdown preview";
        case "html":
            return "Page preview";
        case "svg":
            return "Picture preview";
        case "csv":
        case "tsv":
            return "Table preview";
        case "json":
            return "Data preview";
    }
}
