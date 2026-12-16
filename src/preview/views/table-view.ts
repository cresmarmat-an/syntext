import { h } from "../../ui/dom";
import { guessDelimiter, parseDelimited } from "../delimited";
import type { PreviewView } from "./preview-view";

// Rows drawn at most; past this the table says how many more the file has.
const MAX_ROWS = 5000;

/*
    A CSV or TSV file as a table with a fixed header row and row numbers. CSV files may use
    semicolons or other separators, as spreadsheets in some languages save them.
*/
export function createTableView(format: "csv" | "tsv"): PreviewView {
    const table = h("table", { className: "preview-table" });
    const element = h("div", { className: "preview-scroll preview-table-scroll" }, table);

    return {
        element,
        async render(text) {
            const delimiter = format === "tsv" ? "\t" : guessDelimiter(text);
            const { rows, truncated } = parseDelimited(text, delimiter, MAX_ROWS + 1);
            const [header, ...body] = rows;
            const columns = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
            table.replaceChildren(
                h("thead", {}, header === undefined ? null : tableRow(header, columns, "th", "")),
                h("tbody", {}, ...body.slice(0, MAX_ROWS - 1).map((row, index) => tableRow(row, columns, "td", String(index + 1)))),
            );
            const dataRows = Math.max(0, rows.length - 1);
            const shown = Math.min(dataRows, MAX_ROWS - 1);
            const counted = `${dataRows.toLocaleString()} ${dataRows === 1 ? "row" : "rows"} × ${columns} ${columns === 1 ? "column" : "columns"}`;
            return truncated || shown < dataRows ? `First ${shown.toLocaleString()} rows shown` : counted;
        },
        dispose() {
            table.replaceChildren();
        },
    };
}

function tableRow(cells: readonly string[], columns: number, tag: "th" | "td", number: string): HTMLTableRowElement {
    const row = h("tr", {}, h("th", { className: "preview-row-number", text: number, attrs: { scope: "row" } }));
    for (let index = 0; index < columns; index += 1) {
        row.append(h(tag, { text: cells[index] ?? "" }));
    }
    return row;
}
