export type Listener<T> = (value: T) => void;

export interface Disposable {
    dispose(): void;
}

// Minimal typed event emitter. Listeners added during an emit run on the next emit.
export class Emitter<T> {
    private readonly listeners = new Set<Listener<T>>();

    on(listener: Listener<T>): Disposable {
        this.listeners.add(listener);
        return { dispose: () => this.listeners.delete(listener) };
    }

    emit(value: T): void {
        for (const listener of [...this.listeners]) {
            listener(value);
        }
    }

    clear(): void {
        this.listeners.clear();
    }
}

// Collects disposables so a component can release everything it owns in one call.
export class DisposableStore implements Disposable {
    private readonly items: Disposable[] = [];
    private disposed = false;

    add<T extends Disposable>(item: T): T {
        if (this.disposed) {
            item.dispose();
        } else {
            this.items.push(item);
        }
        return item;
    }

    dispose(): void {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        while (this.items.length > 0) {
            this.items.pop()?.dispose();
        }
    }
}

export function toDisposable(dispose: () => void): Disposable {
    return { dispose };
}
