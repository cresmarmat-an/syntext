import { describe, expect, it } from "vitest";
import { utf8ByteLength } from "./text-size";

const encodedLength = (text: string): number => new TextEncoder().encode(text).length;

describe("utf8ByteLength", () => {
    it("counts nothing for no text", () => {
        expect(utf8ByteLength([])).toBe(0);
        expect(utf8ByteLength([""])).toBe(0);
    });

    it("matches TextEncoder for ASCII, accents, CJK and emoji", () => {
        for (const text of ["hello", "café", "日本語", "a😀b", "mixed ñ 字 🎉\n"]) {
            expect(utf8ByteLength([text])).toBe(encodedLength(text));
        }
    });

    it("adds up chunks", () => {
        expect(utf8ByteLength(["ab", "😀", "é"])).toBe(encodedLength("ab😀é"));
    });
});
