import { Emitter } from "../core/emitter";
import { basename } from "../core/paths";
import { iconForFile, iconForFolder, type ResolvedIconTheme } from "../extensions/icon-theme";
import { h } from "./dom";
import { icon } from "./icons";

/*
    File and folder icons for the explorer, tabs and quick open. An extension icon theme wins
    when one is selected; otherwise Syntext's own glyphs are used, tinted per language in CSS.
*/
export class FileIconProvider {
    private theme: ResolvedIconTheme | null = null;
    readonly onDidChange = new Emitter<void>();

    setTheme(theme: ResolvedIconTheme | null): void {
        this.theme = theme;
        this.onDidChange.emit();
    }

    fileIcon(path: string, languageId: string): Element {
        const uri = this.theme === null ? null : iconForFile(this.theme, basename(path), languageId);
        if (uri !== null) {
            return themedImage(uri);
        }
        const glyph = icon("file", "icon file-glyph");
        glyph.dataset["language"] = languageId;
        return glyph;
    }

    folderIcon(expanded: boolean): Element {
        const uri = this.theme === null ? null : iconForFolder(this.theme, expanded);
        return uri !== null ? themedImage(uri) : icon(expanded ? "folderOpen" : "folder", "icon folder-glyph");
    }
}

function themedImage(uri: string): HTMLImageElement {
    return h("img", { className: "icon themed-icon", attrs: { src: uri, alt: "", draggable: "false" } });
}
