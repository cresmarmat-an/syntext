import { FontStyle } from "./token-metadata";

export const TOKEN_CLASS_PREFIX = "tm-f";

export const FONT_STYLE_CLASSES: ReadonlyArray<{ bit: number; className: string; css: string }> = [
    { bit: FontStyle.italic, className: "tm-i", css: "font-style: italic;" },
    { bit: FontStyle.bold, className: "tm-b", css: "font-weight: 600;" },
    { bit: FontStyle.underline, className: "tm-u", css: "text-decoration: underline;" },
    { bit: FontStyle.strikethrough, className: "tm-s", css: "text-decoration: line-through;" },
];

const STYLE_ELEMENT_ID = "syntext-token-colors";
const HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/;

// One rule per color in the theme's color map; tokens reference colors by index.
export function tokenStylesheet(colorMap: readonly string[]): string {
    const rules: string[] = [];
    colorMap.forEach((color, index) => {
        if (index > 0 && HEX_COLOR.test(color)) {
            rules.push(`.cm-editor .${TOKEN_CLASS_PREFIX}${index} { color: ${color}; }`);
        }
    });
    for (const style of FONT_STYLE_CLASSES) {
        rules.push(`.cm-editor .${style.className} { ${style.css} }`);
    }
    return rules.join("\n");
}

export function applyTokenStylesheet(colorMap: readonly string[]): void {
    let element = document.getElementById(STYLE_ELEMENT_ID);
    if (element === null) {
        element = document.createElement("style");
        element.id = STYLE_ELEMENT_ID;
        document.head.append(element);
    }
    element.textContent = tokenStylesheet(colorMap);
}
