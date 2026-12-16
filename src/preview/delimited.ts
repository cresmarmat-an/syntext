// The result of reading a CSV or TSV file into rows of cells.
export interface DelimitedTable {
    rows: string[][];
    // True when the file has more rows than were read.
    truncated: boolean;
    delimiter: string;
}

const CANDIDATE_DELIMITERS = [",", ";", "\t", "|"];
// Only the first lines are looked at to guess the delimiter.
const DELIMITER_SAMPLE_LINES = 10;

/*
    Reads delimited text the way spreadsheet programs write it: a cell in double quotes may
    hold the delimiter, line breaks and "" for a quote. Both \n and \r\n end a row. Reading
    stops after `maxRows` rows so a huge file cannot freeze the preview.
*/
export function parseDelimited(text: string, delimiter: string, maxRows: number): DelimitedTable {
    if (delimiter.length !== 1) {
        throw new RangeError(`The delimiter must be one character, got ${JSON.stringify(delimiter)}`);
    }
    if (!Number.isInteger(maxRows) || maxRows < 0) {
        throw new RangeError(`maxRows must be a whole number of 0 or more, got ${maxRows}`);
    }
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;
    let index = 0;
    const endRow = (): void => {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
    };
    while (index < text.length) {
        if (rows.length >= maxRows) {
            return { rows, truncated: true, delimiter };
        }
        const char = text[index];
        if (quoted) {
            if (char === '"' && text[index + 1] === '"') {
                cell += '"';
                index += 2;
                continue;
            }
            if (char === '"') {
                quoted = false;
            } else {
                cell += char;
            }
            index += 1;
            continue;
        }
        if (char === '"' && cell.length === 0) {
            quoted = true;
        } else if (char === delimiter) {
            row.push(cell);
            cell = "";
        } else if (char === "\n") {
            endRow();
        } else if (char === "\r" && text[index + 1] === "\n") {
            endRow();
            index += 1;
        } else {
            cell += char;
        }
        index += 1;
    }
    // A last row without a final line break still counts; a trailing line break adds no empty row.
    if (cell.length > 0 || row.length > 0) {
        if (rows.length >= maxRows) {
            return { rows, truncated: true, delimiter };
        }
        endRow();
    }
    return { rows, truncated: false, delimiter };
}

/*
    Picks the delimiter that splits the first lines into the same number of cells most often,
    so a semicolon file from a spreadsheet set to a comma-decimal language reads correctly.
    Falls back to a comma.
*/
export function guessDelimiter(text: string): string {
    const lines = text.split(/\r?\n/, DELIMITER_SAMPLE_LINES).filter((line) => line.length > 0);
    let best = ",";
    let bestScore = 0;
    for (const candidate of CANDIDATE_DELIMITERS) {
        const counts = lines.map((line) => countOutsideQuotes(line, candidate));
        const first = counts[0] ?? 0;
        if (first === 0) {
            continue;
        }
        const consistent = counts.filter((count) => count === first).length;
        const score = consistent * 1000 + first;
        if (score > bestScore) {
            best = candidate;
            bestScore = score;
        }
    }
    return best;
}

function countOutsideQuotes(line: string, delimiter: string): number {
    let count = 0;
    let quoted = false;
    for (const char of line) {
        if (char === '"') {
            quoted = !quoted;
        } else if (char === delimiter && !quoted) {
            count += 1;
        }
    }
    return count;
}
