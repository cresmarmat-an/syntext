/*
    A JSON value as written in the file. Numbers keep their source text, so a 20 digit id or
    1.10 shows exactly as typed instead of being rounded by JavaScript.
*/
export type JsonNode =
    | { type: "object"; entries: Array<{ key: string; value: JsonNode }> }
    | { type: "array"; items: JsonNode[] }
    | { type: "string"; value: string }
    | { type: "number"; raw: string }
    | { type: "boolean"; value: boolean }
    | { type: "null" };

export interface JsonParseError {
    message: string;
    // Where reading stopped, 1-based as the status bar counts.
    line: number;
    column: number;
}

export type JsonParseResult = { ok: true; value: JsonNode } | { ok: false; error: JsonParseError };

export interface JsonParseOptions {
    // JSON with comments, as in tsconfig.json: allows // and /* */ comments and trailing commas.
    allowComments: boolean;
}

// Deeper nesting than this is reported as an error instead of overflowing the call stack.
const MAX_DEPTH = 512;
const NUMBER_PATTERN = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const SIMPLE_ESCAPES: Readonly<Record<string, string>> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };

class JsonSyntaxError extends Error {
    constructor(
        message: string,
        readonly offset: number,
    ) {
        super(message);
    }
}

export function parseJson(text: string, options: JsonParseOptions): JsonParseResult {
    const parser = new Parser(text, options.allowComments);
    try {
        const value = parser.document();
        return { ok: true, value };
    } catch (error: unknown) {
        if (!(error instanceof JsonSyntaxError)) {
            throw error;
        }
        return { ok: false, error: { message: error.message, ...lineAndColumn(text, error.offset) } };
    }
}

function lineAndColumn(text: string, offset: number): { line: number; column: number } {
    let line = 1;
    let lineStart = 0;
    for (let index = 0; index < offset && index < text.length; index += 1) {
        if (text[index] === "\n") {
            line += 1;
            lineStart = index + 1;
        }
    }
    return { line, column: offset - lineStart + 1 };
}

class Parser {
    private position = 0;

    constructor(
        private readonly text: string,
        private readonly allowComments: boolean,
    ) {}

    document(): JsonNode {
        // A byte order mark at the start is common in files saved on Windows.
        if (this.text.charCodeAt(0) === 0xfeff) {
            this.position = 1;
        }
        this.skipSpace();
        if (this.position >= this.text.length) {
            throw new JsonSyntaxError("The file is empty", this.position);
        }
        const value = this.value(0);
        this.skipSpace();
        if (this.position < this.text.length) {
            throw new JsonSyntaxError("Unexpected text after the end of the data", this.position);
        }
        return value;
    }

    private value(depth: number): JsonNode {
        if (depth > MAX_DEPTH) {
            throw new JsonSyntaxError(`Nested more than ${MAX_DEPTH} levels deep`, this.position);
        }
        const char = this.text[this.position];
        switch (char) {
            case "{":
                return this.object(depth);
            case "[":
                return this.array(depth);
            case '"':
                return { type: "string", value: this.string() };
            case "t":
                return this.literal("true", { type: "boolean", value: true });
            case "f":
                return this.literal("false", { type: "boolean", value: false });
            case "n":
                return this.literal("null", { type: "null" });
            default:
                return this.number();
        }
    }

    private object(depth: number): JsonNode {
        this.position += 1;
        const entries: Array<{ key: string; value: JsonNode }> = [];
        this.skipSpace();
        while (this.text[this.position] !== "}") {
            if (this.text[this.position] !== '"') {
                throw new JsonSyntaxError(entries.length === 0 ? 'Expected a key in double quotes or "}"' : "Expected a key in double quotes", this.position);
            }
            const key = this.string();
            this.skipSpace();
            this.expect(":", 'Expected ":" after the key');
            this.skipSpace();
            entries.push({ key, value: this.value(depth + 1) });
            if (!this.separator("}")) {
                break;
            }
        }
        this.expect("}", 'Expected "," or "}"');
        return { type: "object", entries };
    }

    private array(depth: number): JsonNode {
        this.position += 1;
        const items: JsonNode[] = [];
        this.skipSpace();
        while (this.text[this.position] !== "]") {
            items.push(this.value(depth + 1));
            if (!this.separator("]")) {
                break;
            }
        }
        this.expect("]", 'Expected "," or "]"');
        return { type: "array", items };
    }

    /*
        After a member: true when a comma was read and another member follows. A comma right
        before the closing bracket is only allowed in JSON with comments.
    */
    private separator(close: string): boolean {
        this.skipSpace();
        if (this.text[this.position] !== ",") {
            return false;
        }
        const commaAt = this.position;
        this.position += 1;
        this.skipSpace();
        if (this.text[this.position] === close) {
            if (!this.allowComments) {
                throw new JsonSyntaxError("A comma before the closing bracket is not allowed in JSON", commaAt);
            }
            return false;
        }
        return true;
    }

    private string(): string {
        const start = this.position;
        this.position += 1;
        let result = "";
        while (this.position < this.text.length) {
            const char = this.text[this.position] ?? "";
            if (char === '"') {
                this.position += 1;
                return result;
            }
            if (char === "\\") {
                result += this.escape();
                continue;
            }
            if (char.charCodeAt(0) < 0x20) {
                throw new JsonSyntaxError("Line breaks and control characters must be escaped inside a string", this.position);
            }
            result += char;
            this.position += 1;
        }
        throw new JsonSyntaxError("This string is never closed", start);
    }

    private escape(): string {
        const code = this.text[this.position + 1] ?? "";
        const simple = SIMPLE_ESCAPES[code];
        if (simple !== undefined) {
            this.position += 2;
            return simple;
        }
        if (code === "u") {
            const hex = this.text.slice(this.position + 2, this.position + 6);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
                this.position += 6;
                return String.fromCharCode(Number.parseInt(hex, 16));
            }
        }
        throw new JsonSyntaxError("Unknown escape in a string", this.position);
    }

    private number(): JsonNode {
        NUMBER_PATTERN.lastIndex = this.position;
        const match = NUMBER_PATTERN.exec(this.text);
        if (match === null) {
            throw new JsonSyntaxError(this.position >= this.text.length ? "The data ends too early" : "Expected a value", this.position);
        }
        this.position += match[0].length;
        return { type: "number", raw: match[0] };
    }

    private literal(word: string, node: JsonNode): JsonNode {
        if (!this.text.startsWith(word, this.position)) {
            throw new JsonSyntaxError("Expected a value", this.position);
        }
        this.position += word.length;
        return node;
    }

    private expect(char: string, message: string): void {
        this.skipSpace();
        if (this.text[this.position] !== char) {
            throw new JsonSyntaxError(this.position >= this.text.length ? "The data ends too early" : message, this.position);
        }
        this.position += 1;
    }

    private skipSpace(): void {
        while (this.position < this.text.length) {
            const char = this.text[this.position];
            if (char === " " || char === "\t" || char === "\n" || char === "\r") {
                this.position += 1;
            } else if (char === "/" && this.allowComments && this.skipComment()) {
                continue;
            } else {
                return;
            }
        }
    }

    // Skips a comment starting at the current position. False when the slash starts none.
    private skipComment(): boolean {
        const next = this.text[this.position + 1];
        if (next === "/") {
            const end = this.text.indexOf("\n", this.position);
            this.position = end < 0 ? this.text.length : end;
            return true;
        }
        if (next === "*") {
            const end = this.text.indexOf("*/", this.position + 2);
            if (end < 0) {
                throw new JsonSyntaxError("This comment is never closed", this.position);
            }
            this.position = end + 2;
            return true;
        }
        return false;
    }
}
