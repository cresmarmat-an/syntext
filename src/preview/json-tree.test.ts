import { describe, expect, it } from "vitest";
import { parseJson } from "./json-tree";

const strict = { allowComments: false };
const withComments = { allowComments: true };

describe("parseJson", () => {
    it("reads nested values in order and keeps number text", () => {
        const result = parseJson('{"b": [1.10, 12345678901234567890], "a": {"t": true, "n": null, "s": "x\\u0041\\n"}}', strict);
        expect(result).toEqual({
            ok: true,
            value: {
                type: "object",
                entries: [
                    { key: "b", value: { type: "array", items: [{ type: "number", raw: "1.10" }, { type: "number", raw: "12345678901234567890" }] } },
                    {
                        key: "a",
                        value: {
                            type: "object",
                            entries: [
                                { key: "t", value: { type: "boolean", value: true } },
                                { key: "n", value: { type: "null" } },
                                { key: "s", value: { type: "string", value: "xA\n" } },
                            ],
                        },
                    },
                ],
            },
        });
    });

    it("reads empty containers and a byte order mark", () => {
        expect(parseJson("﻿[{}, []]", strict).ok).toBe(true);
    });

    it("reports where a mistake is", () => {
        expect(parseJson('{\n  "a": 1\n  "b": 2\n}', strict)).toEqual({ ok: false, error: { message: 'Expected "," or "}"', line: 3, column: 3 } });
        expect(parseJson('{"a": tru}', strict)).toMatchObject({ ok: false, error: { line: 1, column: 7 } });
        expect(parseJson('"open', strict)).toMatchObject({ ok: false, error: { message: "This string is never closed" } });
        expect(parseJson("[1, 2", strict)).toMatchObject({ ok: false, error: { message: "The data ends too early" } });
        expect(parseJson("  ", strict)).toMatchObject({ ok: false, error: { message: "The file is empty" } });
        expect(parseJson("1 2", strict)).toMatchObject({ ok: false, error: { message: "Unexpected text after the end of the data" } });
    });

    it("allows comments and trailing commas only in JSON with comments", () => {
        const text = '{\n  // note\n  "a": [1, 2,], /* more */\n}';
        expect(parseJson(text, withComments).ok).toBe(true);
        expect(parseJson(text, strict).ok).toBe(false);
        expect(parseJson("[1,]", strict)).toMatchObject({ ok: false, error: { column: 3 } });
        expect(parseJson("[1] /* open", withComments)).toMatchObject({ ok: false, error: { message: "This comment is never closed" } });
    });

    it("rejects raw line breaks in strings and deep nesting without crashing", () => {
        expect(parseJson('"a\nb"', strict).ok).toBe(false);
        expect(parseJson("[".repeat(2000) + "]".repeat(2000), strict)).toMatchObject({ ok: false });
    });
});
