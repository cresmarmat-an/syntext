import { Emitter, type Disposable } from "../core/emitter";
import { formatKeybinding, matchesKeybinding, parseKeybinding, sameKeybinding, type KeyEventLike, type Keybinding } from "../core/keybinding";

export interface CommandDefinition {
    id: string;
    title: string;
    category: string;
    // Default keybinding in the format of core/keybinding.ts.
    keybinding?: string;
    // Hidden commands can be bound to keys but are not listed in the palette.
    hidden?: boolean;
    // False while the command has nothing to act on; menus then show it greyed out.
    isEnabled?(): boolean;
    run(): void | Promise<void>;
}

interface RegisteredCommand {
    definition: CommandDefinition;
    defaultBinding: Keybinding | null;
    // The binding in use: the user's own when they changed it, otherwise the default.
    binding: Keybinding | null;
}

export interface CommandEntry {
    id: string;
    title: string;
    category: string;
    shortcut: string | null;
    defaultShortcut: string | null;
    // True when the user changed or removed this command's shortcut.
    customized: boolean;
}

/*
    Every action the UI exposes (menus, palette, keyboard) goes through this registry, so
    built-in and extension commands behave the same.
*/
export class CommandRegistry {
    private readonly commands = new Map<string, RegisteredCommand>();
    // Shortcuts the user set, by command id; null means they removed the shortcut.
    private overrides = new Map<string, Keybinding | null>();
    readonly onDidChange = new Emitter<void>();
    readonly onDidFail = new Emitter<{ id: string; error: unknown }>();

    constructor(private readonly isMac: boolean) {}

    register(definition: CommandDefinition): Disposable {
        const defaultBinding = definition.keybinding === undefined ? null : parseKeybinding(definition.keybinding, this.isMac);
        const override = this.overrides.get(definition.id);
        this.commands.set(definition.id, { definition, defaultBinding, binding: override === undefined ? defaultBinding : override });
        this.onDidChange.emit();
        return {
            dispose: () => {
                if (this.commands.get(definition.id)?.definition === definition) {
                    this.commands.delete(definition.id);
                    this.onDidChange.emit();
                }
            },
        };
    }

    /*
        Replaces the user's shortcuts. Each value is a keybinding in the text form, or "" to leave
        the command without one. Values that do not parse are skipped, keeping the default.
    */
    setKeybindingOverrides(overrides: Readonly<Record<string, string>>): void {
        const parsed = new Map<string, Keybinding | null>();
        for (const [id, text] of Object.entries(overrides)) {
            if (text === "") {
                parsed.set(id, null);
                continue;
            }
            try {
                parsed.set(id, parseKeybinding(text, this.isMac));
            } catch {
                // A hand-edited or outdated shortcut falls back to the command's default.
            }
        }
        this.overrides = parsed;
        for (const [id, command] of this.commands) {
            const override = parsed.get(id);
            command.binding = override === undefined ? command.defaultBinding : override;
        }
        this.onDidChange.emit();
    }

    // Other listed commands that already use this binding.
    commandsUsing(binding: Keybinding, exceptId: string): CommandEntry[] {
        return this.entries().filter((entry) => {
            const current = this.commands.get(entry.id)?.binding ?? null;
            return entry.id !== exceptId && current !== null && sameKeybinding(current, binding);
        });
    }

    // A stored shortcut as the list shows it, or null when the text is not a keybinding.
    formatStored(text: string): string | null {
        try {
            return formatKeybinding(parseKeybinding(text, this.isMac), this.isMac);
        } catch {
            return null;
        }
    }

    has(id: string): boolean {
        return this.commands.has(id);
    }

    // The command's title as the palette shows it, or null when no such command is registered.
    titleOf(id: string): string | null {
        return this.commands.get(id)?.definition.title ?? null;
    }

    isEnabled(id: string): boolean {
        return this.commands.get(id)?.definition.isEnabled?.() ?? true;
    }

    execute(id: string): void {
        const command = this.commands.get(id);
        if (command === undefined) {
            this.onDidFail.emit({ id, error: new Error(`Unknown command: ${id}`) });
            return;
        }
        try {
            const result = command.definition.run();
            if (result instanceof Promise) {
                result.catch((error: unknown) => this.onDidFail.emit({ id, error }));
            }
        } catch (error: unknown) {
            this.onDidFail.emit({ id, error });
        }
    }

    // Runs the command bound to a key event. Returns true when one ran.
    handleKey(event: KeyEventLike): boolean {
        const id = this.commandForKey(event);
        if (id === null) {
            return false;
        }
        this.execute(id);
        return true;
    }

    // The command bound to a key event, without running it.
    commandForKey(event: KeyEventLike): string | null {
        for (const [id, command] of this.commands) {
            if (command.binding !== null && matchesKeybinding(command.binding, event)) {
                return id;
            }
        }
        return null;
    }

    shortcutFor(id: string): string | null {
        const binding = this.commands.get(id)?.binding ?? null;
        return binding === null ? null : formatKeybinding(binding, this.isMac);
    }

    entries(): CommandEntry[] {
        return [...this.commands.values()]
            .filter((command) => command.definition.hidden !== true)
            .map(({ definition, binding, defaultBinding }) => ({
                id: definition.id,
                title: definition.title,
                category: definition.category,
                shortcut: binding === null ? null : formatKeybinding(binding, this.isMac),
                defaultShortcut: defaultBinding === null ? null : formatKeybinding(defaultBinding, this.isMac),
                customized: this.overrides.has(definition.id),
            }))
            .sort((left, right) => `${left.category}: ${left.title}`.localeCompare(`${right.category}: ${right.title}`));
    }
}
