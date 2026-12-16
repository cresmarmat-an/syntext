import { h } from "../../ui/dom";
import { parseJson, type JsonNode } from "../json-tree";
import type { PreviewContext, PreviewView } from "./preview-view";

// Children drawn per object or array before a "Show more" button; big arrays stay responsive.
const CHILDREN_PER_PAGE = 500;

/*
    A JSON file as a tree that folds open and shut. Folds stay as they were while you type.
    A mistake in the file shows where it is, with a button that moves the cursor there, and
    the tree keeps showing the last version that read correctly.
*/
export function createJsonView(context: PreviewContext): PreviewView {
    const tree = h("div", { className: "preview-json", attrs: { role: "tree" } });
    const problem = h("div", { className: "preview-error", attrs: { hidden: "" } });
    const element = h("div", { className: "preview-scroll" }, problem, tree);
    // Paths of the folds the user opened; the top level starts open.
    const open = new Set<string>([""]);

    return {
        element,
        async render(text) {
            // Comments are allowed where the language mode says JSON with comments, as for tsconfig.json.
            const result = parseJson(text, { allowComments: context.languageId() === "jsonc" });
            if (!result.ok) {
                const { message, line, column } = result.error;
                const jump = h("button", { className: "link-button", text: `Line ${line}, column ${column}`, attrs: { type: "button" } });
                jump.addEventListener("click", () => context.reveal(line, column));
                problem.replaceChildren(h("span", { text: `${message}. ` }), jump);
                problem.hidden = false;
                return "The data has a mistake";
            }
            problem.hidden = true;
            problem.replaceChildren();
            tree.replaceChildren(drawNode(null, result.value, "", open));
            return summary(result.value);
        },
        dispose() {
            tree.replaceChildren();
        },
    };
}

function summary(node: JsonNode): string {
    if (node.type === "object") {
        return `Object with ${node.entries.length} ${node.entries.length === 1 ? "key" : "keys"}`;
    }
    if (node.type === "array") {
        return `List of ${node.items.length} ${node.items.length === 1 ? "item" : "items"}`;
    }
    return "A single value";
}

function drawNode(label: string | null, node: JsonNode, path: string, open: Set<string>): HTMLElement {
    const key = label === null ? null : h("span", { className: "json-key", text: label });
    if (node.type !== "object" && node.type !== "array") {
        return h("div", { className: "json-row", attrs: { role: "treeitem" } }, key, key === null ? null : h("span", { className: "json-colon", text: ": " }), scalar(node));
    }
    const children: Array<{ label: string; node: JsonNode }> =
        node.type === "object" ? node.entries.map((entry) => ({ label: entry.key, node: entry.value })) : node.items.map((item, index) => ({ label: String(index), node: item }));
    const count = children.length;
    const brief = node.type === "object" ? `{${count}}` : `[${count}]`;
    const details = h("details", { className: "json-node", attrs: { role: "treeitem" } });
    const body = h("div", { className: "json-children", attrs: { role: "group" } });
    details.append(h("summary", {}, key, key === null ? null : h("span", { className: "json-colon", text: ": " }), h("span", { className: "json-brief", text: brief })), body);

    let drawn = 0;
    const drawMore = (): void => {
        body.querySelector(":scope > .json-more")?.remove();
        const end = Math.min(count, drawn + CHILDREN_PER_PAGE);
        for (const child of children.slice(drawn, end)) {
            body.append(drawNode(child.label, child.node, `${path}/${child.label.replace(/~/g, "~0").replace(/\//g, "~1")}`, open));
        }
        drawn = end;
        if (drawn < count) {
            const more = h("button", { className: "json-more link-button", text: `Show ${Math.min(CHILDREN_PER_PAGE, count - drawn)} more of ${count - drawn}`, attrs: { type: "button" } });
            more.addEventListener("click", drawMore);
            body.append(more);
        }
    };
    // Children are drawn the first time the fold opens, so a huge file draws only what is seen.
    const ensureDrawn = (): void => {
        if (drawn === 0 && count > 0) {
            drawMore();
        }
    };
    if (open.has(path)) {
        details.open = true;
        ensureDrawn();
    }
    details.addEventListener("toggle", () => {
        if (details.open) {
            open.add(path);
            ensureDrawn();
        } else {
            open.delete(path);
        }
    });
    return details;
}

function scalar(node: Exclude<JsonNode, { type: "object" } | { type: "array" }>): HTMLElement {
    switch (node.type) {
        case "string":
            return h("span", { className: "json-string", text: JSON.stringify(node.value) });
        case "number":
            return h("span", { className: "json-number", text: node.raw });
        case "boolean":
            return h("span", { className: "json-literal", text: String(node.value) });
        case "null":
            return h("span", { className: "json-literal", text: "null" });
    }
}
