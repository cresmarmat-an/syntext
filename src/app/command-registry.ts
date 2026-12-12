import { Emitter, type Disposable } from "../core/emitter";
import { formatKeybinding, matchesKeybinding, parseKeybinding, type KeyEventLike, type Keybinding } from "../core/keybinding";

export interface CommandDefinition {
    id: string;
    title: string;
    category: string;
    // Default keybinding in the format of core/keybinding.ts.
    keybinding?: string;
    // Hidden commands can be bound to keys but are not listed in the palette.
    hidden?: boolean;
    run(): void | Promise<void>;
}

interface RegisteredCommand {
    definition: CommandDefinition;
    binding: Keybinding | null;
}

export interface CommandEntry {
    id: string;
    title: string;
    category: string;
    shortcut: string | null;
}

/*
    Every action the UI exposes (menus, palette, keyboard) goes through this registry, so
    built-in and extension commands behave the same.
*/
export class CommandRegistry {
    private readonly commands = new Map<string, RegisteredCommand>();
    readonly onDidChange = new Emitter<void>();
    readonly onDidFail = new Emitter<{ id: string; error: unknown }>();

    constructor(private readonly isMac: boolean) {}

    register(definition: CommandDefinition): Disposable {
        const binding = definition.keybinding === undefined ? null : parseKeybinding(definition.keybinding, this.isMac);
        this.commands.set(definition.id, { definition, binding });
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

    has(id: string): boolean {
        return this.commands.has(id);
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
            .map(({ definition, binding }) => ({
                id: definition.id,
                title: definition.title,
                category: definition.category,
                shortcut: binding === null ? null : formatKeybinding(binding, this.isMac),
            }))
            .sort((left, right) => `${left.category}: ${left.title}`.localeCompare(`${right.category}: ${right.title}`));
    }
}
