import { h } from "./dom";

// Wraps the characters at `positions` (UTF-16 indices) in <mark>, merging adjacent runs.
export function highlightText(text: string, positions: readonly number[]): Array<Node | string> {
    if (positions.length === 0) {
        return [text];
    }
    const marked = new Set(positions);
    const parts: Array<Node | string> = [];
    let runStart = 0;
    for (let index = 1; index <= text.length; index++) {
        if (index === text.length || marked.has(index) !== marked.has(runStart)) {
            const run = text.slice(runStart, index);
            parts.push(marked.has(runStart) ? h("mark", { text: run }) : run);
            runStart = index;
        }
    }
    return parts;
}
