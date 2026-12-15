import { isSameOrInside, joinPath, rebasePath } from "../core/paths";
import { compileSearch, findInText } from "../core/text-search";
import type { Backend, DirEntry, FileMatches, WorkspaceBackend } from "./backend";

/*
    In-memory backend used when the UI runs in a plain browser (npm run dev without Tauri).
    It keeps the UI usable for layout work and demos. Nothing is written to disk.
*/

const ROOT = "/demo";
const BROWSER_ONLY_MESSAGE = "This needs the Syntext desktop or Android app.";

const SAMPLE_FILES: Readonly<Record<string, string>> = {
    "README.md": "# Demo project\n\nThis folder only exists in memory while Syntext runs in a browser.\n\n## Try\n\n- `Ctrl+P` to open a file\n- `Ctrl+Shift+F` to search\n",
    "src/main.ts": 'import { greet } from "./greet";\n\ninterface Options {\n    name: string;\n    loud: boolean;\n}\n\nexport function run(options: Options): void {\n    const message = greet(options.name);\n    console.log(options.loud ? message.toUpperCase() : message);\n}\n\nrun({ name: "Syntext", loud: false });\n',
    "src/greet.ts": "export function greet(name: string): string {\n    return `Hello, ${name}!`;\n}\n",
    "src/Inventory.luau": "--!strict\nlocal Inventory = {}\nInventory.__index = Inventory\n\nexport type Inventory = typeof(setmetatable({} :: { slots: { string } }, Inventory))\n\nfunction Inventory.new(capacity: number): Inventory\n\tlocal self = setmetatable({ slots = table.create(capacity) }, Inventory)\n\treturn self\nend\n\nfunction Inventory:add(item: string): boolean\n\ttable.insert(self.slots, item)\n\treturn true\nend\n\nreturn Inventory\n",
    "tools/stats.py": "from dataclasses import dataclass\n\n\n@dataclass\nclass Summary:\n    total: int\n    mean: float\n\n\ndef summarize(values: list[float]) -> Summary:\n    total = len(values)\n    return Summary(total, sum(values) / total if total else 0.0)\n",
    "native/lib.rs": "pub struct Counter {\n    value: u64,\n}\n\nimpl Counter {\n    pub fn increment(&mut self) -> u64 {\n        self.value += 1;\n        self.value\n    }\n}\n",
};

function createMemoryWorkspace(): WorkspaceBackend {
    const files = new Map<string, string>(Object.entries(SAMPLE_FILES).map(([relative, text]) => [joinPath(ROOT, relative), text]));
    const directories = new Set<string>([ROOT]);
    for (const path of files.keys()) {
        let parent = path.slice(0, path.lastIndexOf("/"));
        while (parent.length >= ROOT.length) {
            directories.add(parent);
            parent = parent.slice(0, parent.lastIndexOf("/"));
        }
    }

    const requireFile = (path: string): string => {
        const text = files.get(path);
        if (text === undefined) {
            throw new Error(`File not found: ${path}`);
        }
        return text;
    };

    const childrenOf = (path: string): DirEntry[] => {
        const prefix = `${path}/`;
        const names = new Map<string, DirEntry["kind"]>();
        for (const directory of directories) {
            if (directory.startsWith(prefix) && !directory.slice(prefix.length).includes("/")) {
                names.set(directory.slice(prefix.length), "directory");
            }
        }
        for (const file of files.keys()) {
            if (file.startsWith(prefix) && !file.slice(prefix.length).includes("/")) {
                names.set(file.slice(prefix.length), "file");
            }
        }
        return [...names.entries()].map(([name, kind]) => ({ name, kind, path: joinPath(path, name) }));
    };

    const exists = (path: string): boolean => files.has(path) || directories.has(path);

    // Applies `rename` to every file and folder at or under `path`.
    const remapTree = (path: string, rename: (entry: string) => string | null): void => {
        for (const [file, text] of [...files]) {
            if (isSameOrInside(path, file)) {
                files.delete(file);
                const target = rename(file);
                if (target !== null) {
                    files.set(target, text);
                }
            }
        }
        for (const directory of [...directories]) {
            if (isSameOrInside(path, directory)) {
                directories.delete(directory);
                const target = rename(directory);
                if (target !== null) {
                    directories.add(target);
                }
            }
        }
    };

    const requireFreeTarget = (from: string, to: string): void => {
        if (!exists(from)) {
            throw new Error(`${from} does not exist.`);
        }
        if (exists(to)) {
            throw new Error(`${to} already exists.`);
        }
        if (isSameOrInside(from, to)) {
            throw new Error(`${from} cannot go inside itself.`);
        }
    };

    return {
        defaultWorkspace: async () => ROOT,
        openWorkspace: async () => ROOT,
        pickFolder: async () => ROOT,
        storage: { required: false, granted: async () => true, request: async () => true },
        canPickFiles: false,
        pickFile: async () => null,
        readDir: async (path) => childrenOf(path),
        readFile: async (path) => requireFile(path),
        readBytes: async (path) => new TextEncoder().encode(requireFile(path)),
        writeFile: async (path, contents) => {
            files.set(path, contents);
        },
        createFile: async (path) => {
            if (files.has(path)) {
                throw new Error(`A file named ${path} already exists.`);
            }
            files.set(path, "");
        },
        createDir: async (path) => {
            directories.add(path);
        },
        moveEntry: async (from, to) => {
            requireFreeTarget(from, to);
            remapTree(from, (entry) => rebasePath(entry, from, to));
        },
        copyEntry: async (from, to) => {
            requireFreeTarget(from, to);
            for (const [file, text] of [...files]) {
                if (isSameOrInside(from, file)) {
                    files.set(rebasePath(file, from, to), text);
                }
            }
            for (const directory of [...directories]) {
                if (isSameOrInside(from, directory)) {
                    directories.add(rebasePath(directory, from, to));
                }
            }
            return { skippedLinks: 0 };
        },
        deleteEntry: async (path) => {
            remapTree(path, () => null);
            return { trashed: false };
        },
        usesTrash: false,
        canReveal: false,
        revealEntry: unsupported,
        watchFolders: async () => undefined,
        onFoldersChanged: () => undefined,
        listFiles: async (limit) => [...files.keys()].slice(0, limit),
        search: async (options, maxMatches) => {
            const compiled = compileSearch(options);
            if (!compiled.ok) {
                throw new Error(compiled.error);
            }
            const results: FileMatches[] = [];
            let remaining = maxMatches;
            for (const [path, text] of files) {
                if (remaining <= 0) {
                    break;
                }
                const matches = findInText(text, compiled.pattern, remaining);
                if (matches.length > 0) {
                    results.push({ path, matches });
                    remaining -= matches.length;
                }
            }
            return { files: results, truncated: remaining <= 0 };
        },
    };
}

const unsupported = (): Promise<never> => Promise.reject(new Error(BROWSER_ONLY_MESSAGE));

export function createMemoryBackend(): Backend {
    return {
        workspace: createMemoryWorkspace(),
        extensions: {
            canInstallFolder: false,
            list: async () => [],
            readFile: unsupported,
            installZip: unsupported,
            installFolder: unsupported,
            pickFolder: async () => null,
            uninstall: unsupported,
        },
        terminal: { available: false, spawn: unsupported, write: unsupported, resize: unsupported, kill: unsupported },
        window: {
            available: false,
            minimize: unsupported,
            toggleMaximize: unsupported,
            close: unsupported,
            startResize: unsupported,
            isMaximized: async () => false,
            onResized: () => undefined,
            setZoom: unsupported,
            onCloseRequested: () => undefined,
        },
        dialogs: { confirm: async (message) => window.confirm(message) },
        system: {
            takeOpenRequest: async () => null,
            updateSupport: async () => null,
            installNativeUpdate: async () => false,
            installApkUpdate: unsupported,
            openReleasePage: unsupported,
        },
    };
}
