import { extname } from "../core/paths";

/*
    Files that open in a read-only viewer instead of the text editor. Decided by the file
    name's extension; anything not listed opens as text, as before.
*/
export type ViewerKind = "image" | "pdf" | "docx" | "audio" | "video";

interface ViewerFormat {
    kind: ViewerKind;
    mimeType: string;
}

const FORMATS: Readonly<Record<string, ViewerFormat>> = {
    png: { kind: "image", mimeType: "image/png" },
    jpg: { kind: "image", mimeType: "image/jpeg" },
    jpeg: { kind: "image", mimeType: "image/jpeg" },
    gif: { kind: "image", mimeType: "image/gif" },
    webp: { kind: "image", mimeType: "image/webp" },
    bmp: { kind: "image", mimeType: "image/bmp" },
    ico: { kind: "image", mimeType: "image/x-icon" },
    avif: { kind: "image", mimeType: "image/avif" },
    pdf: { kind: "pdf", mimeType: "application/pdf" },
    docx: { kind: "docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
    mp3: { kind: "audio", mimeType: "audio/mpeg" },
    wav: { kind: "audio", mimeType: "audio/wav" },
    ogg: { kind: "audio", mimeType: "audio/ogg" },
    oga: { kind: "audio", mimeType: "audio/ogg" },
    m4a: { kind: "audio", mimeType: "audio/mp4" },
    flac: { kind: "audio", mimeType: "audio/flac" },
    mp4: { kind: "video", mimeType: "video/mp4" },
    m4v: { kind: "video", mimeType: "video/mp4" },
    webm: { kind: "video", mimeType: "video/webm" },
    ogv: { kind: "video", mimeType: "video/ogg" },
};

function formatFor(path: string): ViewerFormat | null {
    // extname gives ".pdf", and nothing for a name that only starts with a dot.
    return FORMATS[extname(path).slice(1).toLowerCase()] ?? null;
}

export function viewerKindFor(path: string): ViewerKind | null {
    return formatFor(path)?.kind ?? null;
}

export function mimeTypeFor(path: string): string {
    return formatFor(path)?.mimeType ?? "application/octet-stream";
}

