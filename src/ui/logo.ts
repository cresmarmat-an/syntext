const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

// The Syntext mark: the official logo's six staggered bars, each in its own syntax color.
const LOGO_BARS: ReadonlyArray<readonly [x: number, y: number, width: number, color: string]> = [
    [287, 169, 491, "#A855F7"],
    [205, 292, 307, "#3B82F6"],
    [266, 414, 410, "#0891B2"],
    [348, 537, 410, "#16A34A"],
    [512, 660, 307, "#D97706"],
    [246, 783, 491, "#E5484D"],
];
const BAR_HEIGHT = 72;

export function logoMark(className = "logo-mark"): SVGSVGElement {
    const svg = document.createElementNS(SVG_NAMESPACE, "svg");
    svg.setAttribute("viewBox", "0 0 1024 1024");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", className);
    for (const [x, y, width, color] of LOGO_BARS) {
        const bar = document.createElementNS(SVG_NAMESPACE, "rect");
        bar.setAttribute("x", String(x));
        bar.setAttribute("y", String(y));
        bar.setAttribute("width", String(width));
        bar.setAttribute("height", String(BAR_HEIGHT));
        bar.setAttribute("rx", String(BAR_HEIGHT / 2));
        bar.setAttribute("fill", color);
        svg.append(bar);
    }
    return svg;
}
