import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { INITIAL } from "vscode-textmate";
import { describe, expect, it } from "vitest";
import type { ExtensionBackend } from "../platform/backend";
import { createTestEngine } from "../test/textmate-fixture";
import { ExtensionService } from "./extension-service";
import { iconForFile } from "./icon-theme";

/*
    Loads examples/extensions/todo-list the way an installed extension is loaded, so the
    example in the docs is proven to work against the real manifest parser, grammar engine,
    theme loader and script API.
*/

const EXAMPLE_ID = "example.todo-list";
const EXAMPLE_ROOT = fileURLToPath(new URL("../../examples/extensions/todo-list/", import.meta.url));

const exampleBackend: ExtensionBackend = {
    canInstallFolder: false,
    list: async () => [{ id: EXAMPLE_ID, manifest: await readFile(join(EXAMPLE_ROOT, "extension.json"), "utf8") }],
    readFile: (_extensionId, relativePath) => readFile(join(EXAMPLE_ROOT, relativePath), "utf8"),
    installZip: () => Promise.reject(new Error("Not available in tests.")),
    installFolder: () => Promise.reject(new Error("Not available in tests.")),
    pickFolder: async () => null,
    uninstall: () => Promise.reject(new Error("Not available in tests.")),
};

async function loadExample(): Promise<ExtensionService> {
    const service = new ExtensionService(exampleBackend, [], () => undefined);
    await service.loadInstalled();
    return service;
}

describe("example Todo Lists extension", () => {
    it("loads with every contribution", async () => {
        const service = await loadExample();
        expect(service.errors).toEqual([]);
        expect(service.languages.detectLanguage("/work/week.todo", "")).toBe("todo");
        expect(service.commands().filter((command) => command.extensionId === EXAMPLE_ID)).toHaveLength(2);
        expect(service.keybindings()).toContainEqual(expect.objectContaining({ command: `${EXAMPLE_ID}.toggleTask`, key: "mod+alt+x" }));
        expect(await service.snippets("todo")).toHaveLength(3);
        expect((await service.languageConfiguration("todo")).lineComment).toBe("#");
    });

    it("highlights tasks, tags, dates and priorities", async () => {
        const service = await loadExample();
        const engine = createTestEngine(service);
        const grammar = await engine.loadGrammar("source.todo");
        expect(grammar).not.toBeNull();
        const scopesOf = (line: string): string[] => (grammar?.tokenizeLine(line, INITIAL).tokens ?? []).flatMap((token) => token.scopes);
        const open = scopesOf("    - [ ] Bread !! 2026-01-31 @shop");
        expect(open).toContain("keyword.control.task.open.todo");
        expect(open).toContain("keyword.operator.priority.todo");
        expect(open).toContain("constant.numeric.date.todo");
        expect(open).toContain("entity.name.tag.todo");
        expect(scopesOf("    - [x] Coffee beans")).toContain("comment.line.task.done.todo");
        expect(scopesOf("Groceries:")).toContain("entity.name.section.todo");
    });

    it("loads its color theme and file icon", async () => {
        const service = await loadExample();
        const theme = await service.loadTheme("todo-dusk");
        expect(theme?.kind).toBe("dark");
        expect(theme?.colors["editor.background"]).toBe("#16131d");
        const icons = await service.loadIconTheme("todo-icons");
        expect(icons).not.toBeNull();
        if (icons !== null) {
            expect(iconForFile(icons, "week.todo", "todo")).toMatch(/^data:image\/svg\+xml/);
            expect(iconForFile(icons, "notes.md", "markdown")).toBeNull();
        }
    });

    it("toggles a task through the script API", async () => {
        let text = "Groceries:\n    - [ ] Oat milk\n";
        const cursor = text.indexOf("Oat");
        const messages: string[] = [];
        const handlers = new Map<string, () => Promise<void>>();
        const syntext = {
            apiVersion: 1,
            commands: { register: (command: string, handler: () => Promise<void>) => handlers.set(command, handler) },
            editor: {
                getActive: async () => ({ path: "/work/list.todo", languageId: "todo", text, selection: { from: cursor, to: cursor } }),
                replaceRange: async (from: number, to: number, replacement: string) => {
                    text = text.slice(0, from) + replacement + text.slice(to);
                },
                setSelection: async () => undefined,
            },
            window: { showMessage: async (message: string) => void messages.push(message) },
            log: () => undefined,
        };
        const script = (await import(/* @vite-ignore */ join(EXAMPLE_ROOT, "main.js"))) as { activate(api: unknown): void };
        script.activate(syntext);
        await handlers.get(`${EXAMPLE_ID}.toggleTask`)?.();
        expect(text).toBe("Groceries:\n    - [x] Oat milk\n");
        await handlers.get(`${EXAMPLE_ID}.countTasks`)?.();
        expect(messages).toEqual(["0 open, 1 done."]);
    });
});
