import { describe, expect, it } from "vitest";
import { mimeTypeFor, viewerKindFor } from "./viewer-kinds";

describe("viewerKindFor", () => {
    it("picks a viewer by extension, ignoring case", () => {
        expect(viewerKindFor("/work/report.PDF")).toBe("pdf");
        expect(viewerKindFor("C:\\docs\\letter.docx")).toBe("docx");
        expect(viewerKindFor("/work/logo.png")).toBe("image");
        expect(viewerKindFor("/work/clip.webm")).toBe("video");
        expect(viewerKindFor("/work/song.mp3")).toBe("audio");
    });

    it("leaves text, SVG and names without an extension to the editor", () => {
        expect(viewerKindFor("/work/main.ts")).toBeNull();
        expect(viewerKindFor("/work/icon.svg")).toBeNull();
        expect(viewerKindFor("/work/Makefile")).toBeNull();
        expect(viewerKindFor("/work/.pdf")).toBeNull();
        expect(viewerKindFor("")).toBeNull();
    });
});

describe("mimeTypeFor", () => {
    it("names the media type for blobs, with a generic fallback", () => {
        expect(mimeTypeFor("/a/photo.jpeg")).toBe("image/jpeg");
        expect(mimeTypeFor("/a/data.bin")).toBe("application/octet-stream");
    });
});
