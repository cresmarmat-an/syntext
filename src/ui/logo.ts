const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

// The Syntext mark (the official logo's six staggered bars), drawn in currentColor.
const LOGO_BARS: ReadonlyArray<readonly [x: number, y: number, width: number]> = [
    [287, 169, 491],
    [205, 292, 307],
    [266, 414, 410],
    [348, 537, 410],
    [512, 660, 307],
    [246, 783, 491],
];
const BAR_HEIGHT = 72;

export function logoMark(className = "logo-mark"): SVGSVGElement {
    const svg = document.createElementNS(SVG_NAMESPACE, "svg");
    svg.setAttribute("viewBox", "0 0 1024 1024");
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", className);
    for (const [x, y, width] of LOGO_BARS) {
        const bar = document.createElementNS(SVG_NAMESPACE, "rect");
        bar.setAttribute("x", String(x));
        bar.setAttribute("y", String(y));
        bar.setAttribute("width", String(width));
        bar.setAttribute("height", String(BAR_HEIGHT));
        bar.setAttribute("rx", String(BAR_HEIGHT / 2));
        svg.append(bar);
    }
    return svg;
}
