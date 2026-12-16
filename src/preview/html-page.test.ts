// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildPreviewPage, PAGE_CONTENT_POLICY, type PageResources } from "./html-page";

function resources(files: Record<string, string>): PageResources & { requested: string[] } {
    const requested: string[] = [];
    return {
        requested,
        fileUrl: async (path) => {
            requested.push(path);
            return path in files ? `blob:${path}` : null;
        },
        stylesheet: async (path) => {
            requested.push(path);
            return files[path] ?? null;
        },
    };
}

describe("buildPreviewPage", () => {
    it("takes out scripts, frames, refreshes and event handlers", async () => {
        const page = await buildPreviewPage(
            '<meta http-equiv="refresh" content="0;url=https://example.com"><base href="https://example.com/"><script>alert(1)</script><iframe src="https://example.com"></iframe><button onclick="alert(1)">Go</button>',
            "/site/index.html",
            null,
            resources({}),
        );
        expect(page.querySelector("script, iframe, base, meta[http-equiv=refresh]")).toBeNull();
        expect(page.querySelector("button")?.hasAttribute("onclick")).toBe(false);
    });

    it("puts the content policy first in the head", async () => {
        const page = await buildPreviewPage("<title>x</title>", "/site/index.html", null, resources({}));
        const first = page.head.firstElementChild;
        expect(first?.getAttribute("http-equiv")).toBe("Content-Security-Policy");
        expect(first?.getAttribute("content")).toBe(PAGE_CONTENT_POLICY);
    });

    it("inlines local stylesheets and drops web ones", async () => {
        const files = resources({ "/site/css/main.css": "body { color: red; }" });
        const page = await buildPreviewPage(
            '<link rel="stylesheet" href="css/main.css" media="screen"><link rel="stylesheet" href="https://cdn.example.com/x.css"><link rel="icon" href="favicon.ico">',
            "/site/index.html",
            null,
            files,
        );
        const styles = page.querySelectorAll("style");
        expect(styles).toHaveLength(1);
        expect(styles[0]?.textContent).toBe("body { color: red; }");
        expect(styles[0]?.getAttribute("media")).toBe("screen");
        expect(page.querySelector("link")).toBeNull();
        expect(files.requested).toEqual(["/site/css/main.css"]);
    });

    it("loads local pictures through the resources and leaves web ones alone", async () => {
        const page = await buildPreviewPage(
            '<img src="img/a.png" srcset="img/a@2x.png 2x"><img src="missing.png"><img src="https://example.com/b.png"><video poster="p.png"></video>',
            "/site/index.html",
            null,
            resources({ "/site/img/a.png": "", "/site/p.png": "" }),
        );
        const images = page.querySelectorAll("img");
        expect(images[0]?.getAttribute("src")).toBe("blob:/site/img/a.png");
        expect(images[0]?.hasAttribute("srcset")).toBe(false);
        expect(images[1]?.hasAttribute("src")).toBe(false);
        expect(images[2]?.getAttribute("src")).toBe("https://example.com/b.png");
        expect(page.querySelector("video")?.getAttribute("poster")).toBe("blob:/site/p.png");
    });
});
