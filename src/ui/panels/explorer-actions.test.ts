import { beforeEach, describe, expect, it } from "vitest";
import { Settings } from "../../app/settings";
import { createMemoryBackend } from "../../platform/memory-backend";
import { WorkspaceService } from "../../workspace/workspace-service";
import { ExplorerActions } from "./explorer-actions";

// A Storage that lives only for one test.
function memoryStorage(): Storage {
    const items = new Map<string, string>();
    return {
        get length() {
            return items.size;
        },
        clear: () => items.clear(),
        getItem: (key) => items.get(key) ?? null,
        key: (index) => [...items.keys()][index] ?? null,
        removeItem: (key) => void items.delete(key),
        setItem: (key, value) => void items.set(key, value),
    };
}

describe("ExplorerActions", () => {
    let workspace: WorkspaceService;
    let actions: ExplorerActions;
    let notices: string[];
    let errors: string[];

    const namesIn = async (folder: string): Promise<string[]> => (await workspace.readDir(folder)).map((entry) => entry.name);

    beforeEach(async () => {
        workspace = new WorkspaceService(createMemoryBackend().workspace, new Settings(memoryStorage()));
        await workspace.open("/demo");
        notices = [];
        errors = [];
        actions = new ExplorerActions({
            workspace,
            notify: (message) => notices.push(message),
            reportError: (message) => errors.push(message),
        });
    });

    it("copies into the same folder under free names", async () => {
        await actions.transfer(["/demo/src/greet.ts"], "/demo/src", "copy");
        const second = await actions.transfer(["/demo/src/greet.ts"], "/demo/src", "copy");
        expect(second).toEqual(["/demo/src/greet copy 2.ts"]);
        expect(await namesIn("/demo/src")).toEqual(expect.arrayContaining(["greet.ts", "greet copy.ts", "greet copy 2.ts"]));
        expect(errors).toEqual([]);
    });

    it("uses up a cut on paste but keeps a copy for the next paste", async () => {
        actions.setClipboard("move", ["/demo/README.md"]);
        expect(actions.isCut("/demo/README.md")).toBe(true);
        expect(await actions.paste("/demo/src")).toEqual(["/demo/src/README.md"]);
        expect(actions.hasClipboard).toBe(false);

        actions.setClipboard("copy", ["/demo/tools/stats.py"]);
        await actions.paste("/demo/src");
        expect(actions.hasClipboard).toBe(true);
        expect(await namesIn("/demo/src")).toContain("stats.py");
        expect(await namesIn("/demo/tools")).toContain("stats.py");
    });

    it("refuses to move a folder into itself and skips moves that change nothing", async () => {
        expect(await actions.transfer(["/demo/src"], "/demo/src", "move")).toEqual([]);
        expect(notices).toHaveLength(1);
        expect(await actions.transfer(["/demo/src/main.ts"], "/demo/src", "move")).toEqual([]);
        expect(await namesIn("/demo/src")).toContain("main.ts");
    });

    it("moves a folder and a file inside it once, as the folder", async () => {
        const moved = await actions.transfer(["/demo/src", "/demo/src/main.ts"], "/demo/tools", "move");
        expect(moved).toEqual(["/demo/tools/src"]);
        expect(await namesIn("/demo/tools/src")).toContain("main.ts");
        expect(errors).toEqual([]);
    });

    it("treats an unchanged name as no rename", async () => {
        expect(await actions.rename("/demo/README.md", "README.md")).toBeNull();
        expect(await actions.rename("/demo/README.md", "NOTES.md")).toBe("/demo/NOTES.md");
    });
});
