/*
    Parses JSON with comments and trailing commas, the format VS Code uses for themes,
    language configuration and snippet files. Comments and trailing commas are removed
    while respecting string literals, then the result goes through JSON.parse.
*/
export function parseJsonc(text: string): unknown {
    return JSON.parse(stripJsonc(text));
}

export function stripJsonc(text: string): string {
    let output = "";
    let index = 0;
    const length = text.length;

    while (index < length) {
        const char = text.charAt(index);
        const next = text.charAt(index + 1);

        if (char === '"') {
            const end = findStringEnd(text, index);
            output += text.slice(index, end);
            index = end;
        } else if (char === "/" && next === "/") {
            index = skipUntilLineEnd(text, index);
        } else if (char === "/" && next === "*") {
            const close = text.indexOf("*/", index + 2);
            index = close < 0 ? length : close + 2;
        } else if (char === "," && isTrailingComma(text, index + 1)) {
            index += 1;
        } else {
            output += char;
            index += 1;
        }
    }
    return output;
}

function findStringEnd(text: string, start: number): number {
    let index = start + 1;
    while (index < text.length) {
        const char = text.charAt(index);
        if (char === "\\") {
            index += 2;
        } else if (char === '"') {
            return index + 1;
        } else {
            index += 1;
        }
    }
    return text.length;
}

function skipUntilLineEnd(text: string, start: number): number {
    const newline = text.indexOf("\n", start);
    return newline < 0 ? text.length : newline;
}

// A comma is trailing when the next significant character closes an object or array.
function isTrailingComma(text: string, from: number): boolean {
    let index = from;
    while (index < text.length) {
        const char = text.charAt(index);
        const next = text.charAt(index + 1);
        if (/\s/.test(char)) {
            index += 1;
        } else if (char === "/" && next === "/") {
            index = skipUntilLineEnd(text, index);
        } else if (char === "/" && next === "*") {
            const close = text.indexOf("*/", index + 2);
            index = close < 0 ? text.length : close + 2;
        } else {
            return char === "}" || char === "]";
        }
    }
    return false;
}
