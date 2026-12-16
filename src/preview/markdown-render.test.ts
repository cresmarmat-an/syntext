// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { ANCHOR_ATTRIBUTE, IMAGE_SOURCE_ATTRIBUTE, LINE_ATTRIBUTE, renderMarkdown, slugify } from "./markdown-render";

function render(text: string): HTMLElement {
    const host = document.createElement("div");
    host.append(renderMarkdown(text));
    return host;
}

describe("renderMarkdown", () => {
    it("renders GitHub style Markdown", () => {
        const host = render("# Title\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\n~~old~~");
        expect(host.querySelector("h1")?.textContent).toBe("Title");
        expect(host.querySelectorAll("td")).toHaveLength(2);
        expect(host.querySelector("input[type=checkbox]")?.hasAttribute("checked")).toBe(true);
        expect(host.querySelector("del")?.textContent).toBe("old");
    });

    it("marks each block with the line it starts on", () => {
        const host = render("# One\n\nfirst paragraph\nstill first\n\n```\ncode\n```\n\nlast");
        const lines = [...host.querySelectorAll(`[${LINE_ATTRIBUTE}]`)].map((block) => block.getAttribute(LINE_ATTRIBUTE));
        expect(lines).toEqual(["0", "2", "5", "9"]);
    });

    it("removes scripts, styles, event handlers and dangerous links", () => {
        const host = render('<script>alert(1)</script><style>body{}</style><img src="x.png" onerror="alert(1)"><a href="javascript:alert(1)">x</a><p style="position:fixed">p</p>');
        expect(host.querySelector("script, style")).toBeNull();
        expect(host.querySelector("[onerror]")).toBeNull();
        expect(host.querySelector("a")?.getAttribute("href") ?? null).toBeNull();
        expect(host.querySelector("p")?.hasAttribute("style")).toBe(false);
    });

    it("holds image addresses back instead of loading them", () => {
        const image = render("![logo](images/logo.png)").querySelector("img");
        expect(image?.hasAttribute("src")).toBe(false);
        expect(image?.getAttribute(IMAGE_SOURCE_ATTRIBUTE)).toBe("images/logo.png");
    });

    it("gives headings unique anchors and no ids", () => {
        const host = render("# Get started\n\n## Get started\n\n## C++ & Rust!");
        const anchors = [...host.querySelectorAll("h1, h2")].map((heading) => heading.getAttribute(ANCHOR_ATTRIBUTE));
        expect(anchors).toEqual(["get-started", "get-started-1", "c--rust"]);
        expect(host.querySelector("[id]")).toBeNull();
    });

    it("renders nothing for empty text", () => {
        expect(render("").childElementCount).toBe(0);
    });
});

describe("slugify", () => {
    it("keeps letters in any script", () => {
        expect(slugify(" Über Größe ")).toBe("über-größe");
    });
});
