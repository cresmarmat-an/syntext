/*
    Small DOM helpers. The UI is plain TypeScript and DOM: no framework, so the bundle stays
    small on phones and every element is owned by the component that created it.
*/

type Child = Node | string | null | undefined | false;

export interface ElementOptions {
    className?: string;
    text?: string;
    title?: string;
    attrs?: Record<string, string>;
    dataset?: Record<string, string>;
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, options: ElementOptions = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    if (options.className !== undefined) {
        element.className = options.className;
    }
    if (options.text !== undefined) {
        element.textContent = options.text;
    }
    if (options.title !== undefined) {
        element.title = options.title;
    }
    for (const [name, value] of Object.entries(options.attrs ?? {})) {
        element.setAttribute(name, value);
    }
    for (const [name, value] of Object.entries(options.dataset ?? {})) {
        element.dataset[name] = value;
    }
    appendChildren(element, children);
    return element;
}

export function appendChildren(parent: Element, children: readonly Child[]): void {
    for (const child of children) {
        if (child === null || child === undefined || child === false) {
            continue;
        }
        parent.append(child);
    }
}

export interface IconButtonOptions {
    icon: SVGElement;
    label: string;
    className?: string;
    onClick: (event: MouseEvent) => void;
}

// Icon-only button with an accessible name and tooltip.
export function iconButton(options: IconButtonOptions): HTMLButtonElement {
    const button = h("button", { className: `icon-button ${options.className ?? ""}`.trim(), title: options.label, attrs: { type: "button", "aria-label": options.label } }, options.icon);
    button.addEventListener("click", (event) => {
        event.stopPropagation();
        options.onClick(event);
    });
    return button;
}

export function clearChildren(element: Element): void {
    element.replaceChildren();
}

export function formatBytes(bytes: number): string {
    const units = ["B", "KB", "MB", "GB"];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return unit === 0 ? `${value} ${units[unit]}` : `${value.toFixed(1)} ${units[unit] ?? ""}`;
}
