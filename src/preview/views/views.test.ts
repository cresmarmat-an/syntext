// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createJsonView } from "./json-view";
import { createMarkdownView } from "./markdown-view";
import type { PreviewContext } from "./preview-view";
import { createTableView } from "./table-view";

function context(overrides: Partial<PreviewContext> = {}): PreviewContext {
    return {
        path: () => "/work/docs/readme.md",
        languageId: () => "markdown",
        workspaceRoot: () => "/work",
        fileUrl: () => Promise.resolve("blob:picture"),
        readText: () => Promise.resolve(null),
        openFile: vi.fn(),
        reveal: vi.fn(),
        ...overrides,
    };
}

describe("markdown view", () => {
    it("shows local pictures, holds back web pictures and counts words", async () => {
        const view = createMarkdownView(context());
        const status = await view.render("# Title\n\nSome words here.\n\n![logo](logo.png) ![web](https://example.com/a.png)");
        expect(status).toBe("4 words");
        const local = view.element.querySelector("img");
        expect(local?.getAttribute("src")).toBe("blob:picture");
        expect(view.element.querySelector(".preview-missing-image")?.textContent).toBe("web");
    });

    it("opens links to local files in the editor", async () => {
        const openFile = vi.fn();
        const view = createMarkdownView(context({ openFile }));
        await view.render("[guide](../guide.md) [site](https://example.com)");
        const links = view.element.querySelectorAll("a");
        links[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        links[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        expect(openFile).toHaveBeenCalledTimes(1);
        expect(openFile).toHaveBeenCalledWith("/work/guide.md");
    });
});

describe("json view", () => {
    it("draws a tree and keeps it while the text has a mistake", async () => {
        const reveal = vi.fn();
        const view = createJsonView(context({ languageId: () => "json", reveal }));
        expect(await view.render('{"name": "syntext", "tags": [1, 2]}')).toBe("Object with 2 keys");
        expect(view.element.querySelector(".json-key")?.textContent).toBe("name");

        expect(await view.render('{"name": }')).toBe("The data has a mistake");
        expect(view.element.querySelector(".json-key")?.textContent).toBe("name");
        view.element.querySelector<HTMLButtonElement>(".preview-error button")?.click();
        expect(reveal).toHaveBeenCalledWith(1, 10);
    });

    it("accepts comments only in JSON with comments", async () => {
        const text = '{\n  // note\n  "a": 1,\n}';
        expect(await createJsonView(context({ languageId: () => "json" })).render(text)).toBe("The data has a mistake");
        expect(await createJsonView(context({ languageId: () => "jsonc" })).render(text)).toBe("Object with 1 key");
    });
});

describe("table view", () => {
    it("puts the first row in the header and numbers the rest", async () => {
        const view = createTableView("csv");
        expect(await view.render("name,size\nalpha,1\n\"b, c\",2\n")).toBe("2 rows × 2 columns");
        const headers = [...view.element.querySelectorAll("thead th")].map((cell) => cell.textContent);
        expect(headers).toEqual(["", "name", "size"]);
        const lastRow = [...view.element.querySelectorAll("tbody tr:last-child > *")].map((cell) => cell.textContent);
        expect(lastRow).toEqual(["2", "b, c", "2"]);
    });
});
