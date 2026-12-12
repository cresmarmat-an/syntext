/*
    vscode-textmate packs each token's style into a 32-bit number (tokenizeLine2).
    Layout: bits 11-14 font style, bits 15-23 foreground color index, bits 24-31 background.
    The library does not export its decoder, so the two fields the editor uses are read here.
*/

const FONT_STYLE_OFFSET = 11;
const FONT_STYLE_MASK = 0b1111;
const FOREGROUND_OFFSET = 15;
const FOREGROUND_MASK = 0b1_1111_1111;

export const FontStyle = {
    italic: 1,
    bold: 2,
    underline: 4,
    strikethrough: 8,
} as const;

// Color index 1 is the theme's default foreground; 0 means "not set".
export const DEFAULT_FOREGROUND_INDEX = 1;

export function foregroundIndex(metadata: number): number {
    return (metadata >>> FOREGROUND_OFFSET) & FOREGROUND_MASK;
}

export function fontStyle(metadata: number): number {
    return (metadata >>> FONT_STYLE_OFFSET) & FONT_STYLE_MASK;
}
