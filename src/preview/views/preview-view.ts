// What every kind of preview can reach while it renders.
export interface PreviewContext {
    // Path of the file being previewed; it changes when the file is renamed.
    path(): string;
    // The file's language mode, such as "jsonc" for JSON with comments.
    languageId(): string;
    workspaceRoot(): string | null;
    // An address the preview can load a local file from, or null when it cannot be read.
    fileUrl(path: string): Promise<string | null>;
    // A local file's text: the editor's unsaved text when it is open, else the file on disk.
    readText(path: string): Promise<string | null>;
    // Opens a local file a link points to.
    openFile(path: string): void;
    // Moves the editor's cursor to a place in the previewed text, 1-based.
    reveal(line: number, column: number): void;
}

// One kind of rendered view: Markdown, a page, a picture, a table or a data tree.
export interface PreviewView {
    readonly element: HTMLElement;
    /*
        Draws `text`. Resolves with a short status for the toolbar, such as a row count. A
        render that was overtaken by a newer one may still resolve; the caller drops it.
    */
    render(text: string): Promise<string>;
    // Scrolls to show source line `line` (0-based, may be fractional) at the top.
    scrollToLine?(line: number): void;
    dispose(): void;
}
