import { describe, expect, it } from "vitest";
import { createTestEngine, createTestExtensionService } from "../test/textmate-fixture";
import { scanSymbols } from "./symbol-scanner";

const service = createTestExtensionService();
const engine = createTestEngine(service);

async function symbolsOf(languageId: string, source: string): Promise<Array<[string, string, number]>> {
    const scope = service.languages.grammarScopeForLanguage(languageId);
    expect(scope).toBeDefined();
    const grammar = await engine.loadGrammar(scope ?? "");
    expect(grammar).not.toBeNull();
    if (grammar === null) {
        return [];
    }
    const symbols = await scanSymbols(grammar, source.split("\n"), () => false);
    return (symbols ?? []).map((symbol) => [symbol.name, symbol.kind, symbol.line]);
}

describe("scanSymbols", () => {
    it("finds TypeScript declarations and skips calls", async () => {
        const source = [
            "import { greet } from './greet';",
            "interface Options { name: string }",
            "export class Runner {",
            "    run(options: Options): void {",
            "        greet(options.name);",
            "    }",
            "}",
            "export function main(): void {",
            "    new Runner().run({ name: 'x' });",
            "}",
            "type Id = string;",
            "enum Mode { A }",
        ].join("\n");
        expect(await symbolsOf("typescript", source)).toEqual([
            ["Options", "type", 2],
            ["Runner", "class", 3],
            ["run", "function", 4],
            ["main", "function", 8],
            ["Id", "type", 11],
            ["Mode", "type", 12],
        ]);
    });

    it("finds Python classes and functions", async () => {
        const source = ["class Summary:", "    def total(self):", "        return len(self.values)", "", "def summarize(values):", "    print(values)"].join("\n");
        expect(await symbolsOf("python", source)).toEqual([
            ["Summary", "class", 1],
            ["total", "function", 2],
            ["summarize", "function", 5],
        ]);
    });

    it("finds Luau functions including methods", async () => {
        const source = ["local Inventory = {}", "function Inventory.new(capacity: number)", "    return setmetatable({}, Inventory)", "end", "function Inventory:add(item: string)", "    table.insert(self.slots, item)", "end", "local function helper() end"].join("\n");
        const names = (await symbolsOf("luau", source)).map(([name]) => name);
        expect(names).toEqual(expect.arrayContaining(["new", "add", "helper"]));
        expect(names).not.toContain("insert");
        expect(names).not.toContain("setmetatable");
    });

    it("finds Rust items", async () => {
        const source = ["pub struct Counter { value: u64 }", "impl Counter {", "    pub fn increment(&mut self) -> u64 { self.value }", "}", "fn main() { Counter::increment(); }"].join("\n");
        const symbols = await symbolsOf("rust", source);
        expect(symbols).toEqual(expect.arrayContaining([["Counter", "class", 1], ["increment", "function", 3], ["main", "function", 5]]));
    });

    it("uses Markdown headings as the outline", async () => {
        expect(await symbolsOf("markdown", "# Title\n\nText\n\n## Section two\n")).toEqual([
            ["Title", "heading", 1],
            ["Section two", "heading", 5],
        ]);
    });
});
