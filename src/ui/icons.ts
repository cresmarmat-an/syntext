/*
    Line icons drawn for Syntext on a 24 unit grid, stroked with currentColor so they follow
    the theme. Each entry is the inner SVG markup.
*/

const ICON_PATHS = {
    folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    folderOpen: '<path d="M3.5 17V7.5a2 2 0 0 1 2-2h3.6l2 2h6.4a2 2 0 0 1 2 2V11"/><path d="M3.5 17l2.3-5.2a1.5 1.5 0 0 1 1.4-.9h13.1a1 1 0 0 1 .9 1.4l-2.2 4.9a2 2 0 0 1-1.8 1.3H5.5a2 2 0 0 1-2-1.5z"/>',
    file: '<path d="M6.5 3.5h7l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3.5V8H18"/>',
    filePlus: '<path d="M6.5 3.5h7l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3.5V8H18M11.5 11.5v5M9 14h5"/>',
    folderPlus: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M12 10.5v5M9.5 13h5"/>',
    // Two stacked pages, for the Files panel.
    files: '<path d="M5 17.5V4.5a1.5 1.5 0 0 1 1.5-1.5H13"/><path d="M9.5 7h5.5l4 4v8.5a1.5 1.5 0 0 1-1.5 1.5h-8a1.5 1.5 0 0 1-1.5-1.5v-11A1.5 1.5 0 0 1 9.5 7z"/><path d="M15 7v4h4M11 14.5h5M11 17.5h5"/>',
    fileSearch: '<path d="M13 20.5H6.5A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5h7l4.5 4.5v3"/><path d="M13.5 3.5V8H18"/><circle cx="15.5" cy="15.5" r="3"/><path d="M17.7 17.7l2.3 2.3"/>',
    // A lightning bolt for "run a command", so it cannot be mistaken for the terminal window.
    commandPalette: '<path d="M13.5 3L5.5 13.5h6l-1.5 7.5 8.5-11h-6.2z"/>',
    search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
    replace: '<path d="M4 7.5h10.5M11.5 4.5l3 3-3 3M20 16.5H9.5M12.5 13.5l-3 3 3 3"/>',
    outline: '<path d="M4.5 6h2M9.5 6h10M7 12h2M11.5 12h8M7 18h2M11.5 18h8"/>',
    terminal: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M7.5 10l3 2.5-3 2.5M12.5 15.5h4"/>',
    extensions: '<path d="M9.5 4.5h-3a2 2 0 0 0-2 2v3a2.2 2.2 0 1 1 0 4.4v3.6a2 2 0 0 0 2 2h3.6a2.2 2.2 0 1 1 4.4 0h3a2 2 0 0 0 2-2v-3a2.2 2.2 0 1 0 0-4.4V6.5a2 2 0 0 0-2-2h-3.6a2.2 2.2 0 1 0-4.4 0z"/>',
    split: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M12 4.5v15"/>',
    splitDown: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 12h17"/>',
    float: '<rect x="3.5" y="7.5" width="13" height="12" rx="2"/><path d="M9.5 4.5h9a2 2 0 0 1 2 2v9"/>',
    maximizePanel: '<path d="M4.5 9.5v-5h5M19.5 9.5v-5h-5M4.5 14.5v5h5M19.5 14.5v5h-5"/>',
    restorePanel: '<path d="M9.5 4.5v5h-5M14.5 4.5v5h5M9.5 19.5v-5h-5M14.5 19.5v-5h5"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    grip: '<circle cx="9" cy="7" r="1.1" fill="currentColor" stroke="none"/><circle cx="15" cy="7" r="1.1" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="9" cy="17" r="1.1" fill="currentColor" stroke="none"/><circle cx="15" cy="17" r="1.1" fill="currentColor" stroke="none"/>',
    chevronRight: '<path d="M10 6.5l5.5 5.5-5.5 5.5"/>',
    chevronDown: '<path d="M6.5 10l5.5 5.5 5.5-5.5"/>',
    arrowLeft: '<path d="M19 12H5.5M11 6.5L5.5 12l5.5 5.5"/>',
    arrowRight: '<path d="M5 12h13.5M13 6.5l5.5 5.5-5.5 5.5"/>',
    arrowUp: '<path d="M12 19V5.5M6.5 11L12 5.5l5.5 5.5"/>',
    arrowDown: '<path d="M12 5v13.5M6.5 13l5.5 5.5 5.5-5.5"/>',
    // A keyboard with an arrow under it: put the on-screen keyboard away.
    keyboardHide: '<rect x="3" y="3.5" width="18" height="10.5" rx="2"/><path d="M6.5 7h.5M9.5 7h.5M12.5 7h.5M15.5 7h.5M9 10.5h6M9.5 17.5l2.5 2.5 2.5-2.5"/>',
    plus: '<path d="M12 5.5v13M5.5 12h13"/>',
    refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/>',
    preview: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    collapse: '<path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4"/>',
    command: '<path d="M9 9h6v6H9zM9 9V7a2 2 0 1 0-2 2zM15 9V7a2 2 0 1 1 2 2zM9 15v2a2 2 0 1 1-2-2zM15 15v2a2 2 0 1 0 2-2z"/>',
    settings: '<path d="M18.2 9.9L20.4 10.4L20.4 13.6L18.2 14.1L17.9 14.9L19.1 16.8L16.8 19.1L14.9 17.9L14.1 18.2L13.6 20.4L10.4 20.4L9.9 18.2L9.1 17.9L7.2 19.1L4.9 16.8L6.1 14.9L5.8 14.1L3.6 13.6L3.6 10.4L5.8 9.9L6.1 9.1L4.9 7.2L7.2 4.9L9.1 6.1L9.9 5.8L10.4 3.6L13.6 3.6L14.1 5.8L14.9 6.1L16.8 4.9L19.1 7.2L17.9 9.1z"/><circle cx="12" cy="12" r="2.8"/>',
    windowMinimize: '<path d="M6.5 12.5h11"/>',
    windowMaximize: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
    windowRestore: '<rect x="6.5" y="8.5" width="9" height="9" rx="1.5"/><path d="M9 6.5h7a1.5 1.5 0 0 1 1.5 1.5v7"/>',
    caseSensitive: '<path d="M3.5 17l3.5-10 3.5 10M4.8 13.5h4.4"/><path d="M16.5 17v-1M16.5 10.5c2 0 3 .9 3 2.6V17M19.5 14.2c-.9-.6-5-.9-5 1.3 0 1.9 3.6 1.9 5-.4"/>',
    wholeWord: '<path d="M4 17V9.5M4 13.5c0-2.4 4-2.4 4 0s-4 2.4-4 0M14.5 11.5c-.6-1-4-1.2-4 1.9s3.4 2.9 4 1.9M3.5 19.5h17M18 9.5V17M18 13.5c0-2.4 3-2.4 3 0s-3 2.4-3 0"/>',
    regex: '<path d="M16 4.5v7M13 6.3l6 3.4M19 6.3l-6 3.4"/><rect x="5" y="14.5" width="4.5" height="4.5" rx="1"/>',
    check: '<path d="M5.5 12.5l4 4 9-9"/>',
    circle: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
    moreHorizontal: '<circle cx="6" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
    undo: '<path d="M9 7.5L5 11.5l4 4M5 11.5h9a5 5 0 0 1 0 10h-2"/>',
    redo: '<path d="M15 7.5l4 4-4 4M19 11.5h-9a5 5 0 0 0 0 10h2"/>',
    keyboardTab: '<path d="M4 12h12.5M12.5 8l4 4-4 4M20 6.5v11"/>',
    save: '<path d="M5.5 4.5h10l3 3v10a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z"/><path d="M8 4.5v4h7v-4M8 19.5v-5h8v5"/>',
    package: '<path d="M12 3.5l7.5 4v9L12 20.5l-7.5-4v-9z"/><path d="M4.5 7.5L12 11.5l7.5-4M12 11.5v9"/>',
    trash: '<path d="M5 7h14M9.5 7V5h5v2M7 7l1 12.5h8L17 7"/>',
    menu: '<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>',
    symbolFunction: '<path d="M14.5 5.5c-2.5-.5-3.5.5-3.5 3V19c0 1.5-1 2-2.5 1.5M8 10.5h6"/>',
    symbolClass: '<path d="M15.5 7.5a5 5 0 1 0 0 9"/>',
    symbolType: '<path d="M6 6.5h12M12 6.5v11"/>',
    symbolModule: '<path d="M8 5.5c-2 0-2.5 1-2.5 2.5v2c0 1-1 2-2 2 1 0 2 1 2 2v2c0 1.5.5 2.5 2.5 2.5M16 5.5c2 0 2.5 1 2.5 2.5v2c0 1 1 2 2 2-1 0-2 1-2 2v2c0 1.5-.5 2.5-2.5 2.5"/>',
    symbolHeading: '<path d="M6.5 5.5v13M17.5 5.5v13M6.5 12h11"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.2"/>',
    warning: '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4.5M12 17v.2"/>',
    error: '<circle cx="12" cy="12" r="8.5"/><path d="M9 9l6 6M15 9l-6 6"/>',
    bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2h-14z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    output: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M7.5 9h9M7.5 12.5h6M7.5 16h8"/>',
    zoomIn: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M8 10.5h5M10.5 8v5"/>',
    zoomOut: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M8 10.5h5"/>',
    // "1:1", for showing a picture or page at its real size.
    actualSize: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M8 10l1.5-1v6M15 10l1.5-1v6M12 11v.2M12 14v.2"/>',
    fitPage: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M7 12h10M9 10l-2 2 2 2M15 10l2 2-2 2"/>',
    // A pen, for the editor's settings.
    edit: '<path d="M14.5 5.5l4 4L9 19H5v-4z"/><path d="M12.5 7.5l4 4"/>',
    palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.5-1.8-.4-1.2.3-2.2 1.5-2.2h2a3.5 3.5 0 0 0 3.5-3.5c0-5.2-3.8-9.5-8.5-9.5z"/><circle cx="7.8" cy="11.5" r="1" fill="currentColor" stroke="none"/><circle cx="10.5" cy="7.5" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="8" r="1" fill="currentColor" stroke="none"/>',
    keyboard: '<rect x="2.5" y="6.5" width="19" height="11" rx="2"/><path d="M6 10h.5M9 10h.5M12 10h.5M15 10h.5M18 10h.5M6 13h.5M18 13h.5M9 13h6"/>',
    /*
        Two heavier arcs chasing each other round a circle, each ending in a solid arrowhead:
        updates. Refresh is one thin arc with an open head, so the two read as different actions.
    */
    update: '<path d="M5 12a7 7 0 0 1 12.2-4.7M19 12a7 7 0 0 1-12.2 4.7" stroke-width="2.4"/><path d="M19.6 4.9l-.3 5.3-5.2-1.5z" fill="currentColor" stroke-width="1.2"/><path d="M4.4 19.1l.3-5.3 5.2 1.5z" fill="currentColor" stroke-width="1.2"/>',
    folderClose: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M10 11.5l4 4M14 11.5l-4 4"/>',
    // A page with a tab on top, for the list of open files.
    tabs: '<path d="M3.5 9v9.5a1.5 1.5 0 0 0 1.5 1.5h14a1.5 1.5 0 0 0 1.5-1.5V10.5a1.5 1.5 0 0 0-1.5-1.5H3.5z"/><path d="M3.5 9V5.5A1.5 1.5 0 0 1 5 4h5a1.5 1.5 0 0 1 1.5 1.5V9M14 6.5h4.5"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
} as const;

export type IconName = keyof typeof ICON_PATHS;

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

export function icon(name: IconName, className = "icon"): SVGSVGElement {
    const svg = document.createElementNS(SVG_NAMESPACE, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.7");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", className);
    // Static markup from this file only; no user input reaches innerHTML.
    svg.innerHTML = ICON_PATHS[name];
    return svg;
}
