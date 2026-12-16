import { describe, expect, it } from "vitest";
import { guessDelimiter, parseDelimited } from "./delimited";

describe("parseDelimited", () => {
    it("splits rows and cells", () => {
        expect(parseDelimited("a,b\n1,2\n", ",", 100)).toEqual({ rows: [["a", "b"], ["1", "2"]], truncated: false, delimiter: "," });
    });

    it("reads quoted cells with delimiters, line breaks and doubled quotes", () => {
        const text = 'name,note\r\n"Smith, Jo","said ""hi""\nthen left"\r\n';
        expect(parseDelimited(text, ",", 100).rows).toEqual([
            ["name", "note"],
            ["Smith, Jo", 'said "hi"\nthen left'],
        ]);
    });

    it("keeps empty cells and a last row without a line break", () => {
        expect(parseDelimited("a,,c\n,,", ",", 100).rows).toEqual([
            ["a", "", "c"],
            ["", "", ""],
        ]);
    });

    it("returns no rows for empty text", () => {
        expect(parseDelimited("", ",", 100)).toEqual({ rows: [], truncated: false, delimiter: "," });
    });

    it("stops at the row limit and says so", () => {
        const result = parseDelimited("1\n2\n3\n", ",", 2);
        expect(result.rows).toEqual([["1"], ["2"]]);
        expect(result.truncated).toBe(true);
        expect(parseDelimited("1\n2", ",", 1).truncated).toBe(true);
        expect(parseDelimited("1\n2\n", ",", 2).truncated).toBe(false);
    });

    it("rejects a bad delimiter or row limit", () => {
        expect(() => parseDelimited("a", ",,", 1)).toThrow(RangeError);
        expect(() => parseDelimited("a", ",", -1)).toThrow(RangeError);
    });
});

describe("guessDelimiter", () => {
    it("finds semicolons, tabs and commas", () => {
        expect(guessDelimiter("a;b;c\n1,5;2;3\n")).toBe(";");
        expect(guessDelimiter("a\tb\n1\t2\n")).toBe("\t");
        expect(guessDelimiter('a,b\n"x;y",2\n')).toBe(",");
    });

    it("falls back to a comma", () => {
        expect(guessDelimiter("just one column\n")).toBe(",");
        expect(guessDelimiter("")).toBe(",");
    });
});
