const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

// The Syntext mark: the official logo's six staggered bars.
const LOGO_BARS: ReadonlyArray<readonly [x: number, y: number, width: number]> = [
    [287, 169, 491],
    [205, 292, 307],
    [266, 414, 410],
    [348, 537, 410],
    [512, 660, 307],
    [246, 783, 491],
];
const BAR_HEIGHT = 72;

/*
    Brushed silver along each bar, left to right: bright white into cool steel, with a small
    lift at the rounded right end. The gradient uses each bar's own box, so one definition
    serves all six bars.
*/
const SILVER_STOPS: ReadonlyArray<readonly [offset: number, color: string]> = [
    [0, "#FFFFFF"],
    [0.3, "#F4F7FA"],
    [0.55, "#DCE3EB"],
    [0.76, "#B2BAC5"],
    [0.93, "#8B94A1"],
    [1, "#9CA4AF"],
];

// Every mark in the document needs its own gradient id, since ids are shared page wide.
let nextGradientId = 0;

function silverGradient(id: string): SVGLinearGradientElement {
    const gradient = document.createElementNS(SVG_NAMESPACE, "linearGradient");
    gradient.setAttribute("id", id);
    gradient.setAttribute("x1", "0");
    gradient.setAttribute("x2", "1");
    gradient.setAttribute("y1", "0");
    gradient.setAttribute("y2", "0");
    for (const [offset, color] of SILVER_STOPS) {
        const stop = document.createElementNS(SVG_NAMESPACE, "stop");
        stop.setAttribute("offset", String(offset));
        stop.setAttribute("stop-color", color);
        gradient.append(stop);
    }
    return gradient;
}

export function logoMark(className = "logo-mark"): SVGSVGElement {
    const svg = document.createElementNS(SVG_NAMESPACE, "svg");
    svg.setAttribute("viewBox", "0 0 1024 1024");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", className);
    const gradientId = `logo-silver-${nextGradientId++}`;
    const defs = document.createElementNS(SVG_NAMESPACE, "defs");
    defs.append(silverGradient(gradientId));
    svg.append(defs);
    for (const [x, y, width] of LOGO_BARS) {
        const bar = document.createElementNS(SVG_NAMESPACE, "rect");
        bar.setAttribute("x", String(x));
        bar.setAttribute("y", String(y));
        bar.setAttribute("width", String(width));
        bar.setAttribute("height", String(BAR_HEIGHT));
        bar.setAttribute("rx", String(BAR_HEIGHT / 2));
        bar.setAttribute("fill", `url(#${gradientId})`);
        svg.append(bar);
    }
    return svg;
}
