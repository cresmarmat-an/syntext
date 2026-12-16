import { describe, expect, it } from "vitest";
import { BackStack } from "./back-stack";

describe("BackStack", () => {
    it("closes nothing when empty", () => {
        expect(new BackStack().closeTop()).toBe(false);
    });

    it("closes the newest overlay first", () => {
        const stack = new BackStack();
        const closed: string[] = [];
        const sheet = stack.push(() => {
            closed.push("sheet");
            sheet.dispose();
        });
        const menu = stack.push(() => {
            closed.push("menu");
            menu.dispose();
        });
        expect(stack.closeTop()).toBe(true);
        expect(stack.closeTop()).toBe(true);
        expect(stack.closeTop()).toBe(false);
        expect(closed).toEqual(["menu", "sheet"]);
    });

    it("forgets an overlay that closed another way, and ignores a second dispose", () => {
        const stack = new BackStack();
        const depths: number[] = [];
        stack.onDidChangeDepth.on((depth) => depths.push(depth));
        const first = stack.push(() => undefined);
        const second = stack.push(() => undefined);
        first.dispose();
        first.dispose();
        expect(stack.depth).toBe(1);
        second.dispose();
        expect(depths).toEqual([1, 2, 1, 0]);
    });

    it("does not loop when a closer leaves itself on the stack", () => {
        const stack = new BackStack();
        let calls = 0;
        stack.push(() => calls++);
        stack.closeTop();
        expect(calls).toBe(1);
        expect(stack.depth).toBe(1);
    });
});
