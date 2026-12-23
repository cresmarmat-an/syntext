import { Emitter } from "../core/emitter";
import type { TextMateEngine } from "../editor/textmate/engine";
import { applyTokenStylesheet } from "../editor/textmate/theme-css";
import { errorMessage, type ExtensionService } from "../extensions/extension-service";
import type { ResolvedTheme } from "../extensions/theme";
import type { FileIconProvider } from "../ui/file-icons";
import { DEFAULT_THEME_ID, type Settings } from "./settings";

/*
    Theme color keys Syntext reads, mapped to the CSS variables the stylesheets use. Everything
    else in the workbench follows the theme's kind (dark or light).
*/
const THEME_COLOR_VARIABLES: ReadonlyArray<readonly [string, string]> = [
    ["editor.background", "--editor-bg"],
    ["editor.foreground", "--editor-fg"],
    ["editor.lineHighlightBackground", "--editor-line-highlight"],
    ["editor.selectionBackground", "--editor-selection"],
    ["editorCursor.foreground", "--editor-cursor"],
    ["editorLineNumber.foreground", "--editor-gutter-fg"],
    ["editorLineNumber.activeForeground", "--editor-gutter-active-fg"],
    ["focusBorder", "--accent"],
];

export type ThemeKind = "dark" | "light";

// Applies the selected color theme and file icon theme, and re-applies them when extensions change.
export class ThemeService {
    private kind: ThemeKind = "dark";
    // Counts color theme loads so a slow load never overwrites a theme chosen after it.
    private colorThemeRequest = 0;
    private iconThemeRequest = 0;
    private pendingColorTheme: Promise<void> = Promise.resolve();
    private pendingIconTheme: Promise<void> = Promise.resolve();
    // Fired after every color theme is applied, also between two themes of the same kind.
    readonly onDidApplyColors = new Emitter<ThemeKind>();
    readonly onDidFail = new Emitter<string>();

    constructor(
        private readonly extensions: ExtensionService,
        private readonly engine: TextMateEngine,
        private readonly settings: Settings,
        private readonly icons: FileIconProvider,
    ) {
        extensions.onDidChange.on(() => void this.applyAll());
        // The Settings page and Reset change these keys directly, so the theme follows the setting.
        settings.onDidChange.on((key) => {
            if (key === "themeId") {
                this.pendingColorTheme = this.applyColorTheme(settings.get("themeId"));
            } else if (key === "iconThemeId") {
                this.pendingIconTheme = this.applyIconTheme(settings.get("iconThemeId"));
            }
        });
    }

    get currentKind(): ThemeKind {
        return this.kind;
    }

    get colorThemeId(): string {
        return this.settings.get("themeId");
    }

    get iconThemeId(): string | null {
        return this.settings.get("iconThemeId");
    }

    async applyAll(): Promise<void> {
        await Promise.all([this.applyColorTheme(this.settings.get("themeId")), this.applyIconTheme(this.settings.get("iconThemeId"))]);
    }

    async selectColorTheme(themeId: string): Promise<void> {
        this.settings.set("themeId", themeId);
        await this.pendingColorTheme;
    }

    async selectIconTheme(themeId: string | null): Promise<void> {
        this.settings.set("iconThemeId", themeId);
        await this.pendingIconTheme;
    }

    private async applyColorTheme(themeId: string): Promise<void> {
        const request = ++this.colorThemeRequest;
        let theme: ResolvedTheme | null = null;
        try {
            theme = await this.extensions.loadTheme(themeId);
        } catch (error: unknown) {
            this.onDidFail.emit(`Could not load color theme "${themeId}": ${errorMessage(error)}`);
        }
        if (theme === null && themeId !== DEFAULT_THEME_ID) {
            // The theme's extension was removed or is broken; fall back without changing the saved choice.
            theme = await this.extensions.loadTheme(DEFAULT_THEME_ID);
        }
        if (theme === null || request !== this.colorThemeRequest) {
            return;
        }
        this.engine.setTheme(theme);
        applyTokenStylesheet(this.engine.colorMap);
        applyThemeColors(theme);
        this.kind = theme.kind;
        this.onDidApplyColors.emit(theme.kind);
    }

    private async applyIconTheme(themeId: string | null): Promise<void> {
        const request = ++this.iconThemeRequest;
        if (themeId === null) {
            this.icons.setTheme(null);
            return;
        }
        try {
            const theme = await this.extensions.loadIconTheme(themeId);
            if (request === this.iconThemeRequest) {
                this.icons.setTheme(theme);
            }
        } catch (error: unknown) {
            if (request === this.iconThemeRequest) {
                this.icons.setTheme(null);
                this.onDidFail.emit(`Could not load file icon theme "${themeId}": ${errorMessage(error)}`);
            }
        }
    }
}

function applyThemeColors(theme: ResolvedTheme): void {
    const root = document.documentElement;
    root.dataset["theme"] = theme.kind;
    for (const [key, variable] of THEME_COLOR_VARIABLES) {
        const value = theme.colors[key];
        if (value === undefined) {
            root.style.removeProperty(variable);
        } else {
            root.style.setProperty(variable, value);
        }
    }
}
