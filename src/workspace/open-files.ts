// The files that were open in one folder, so coming back to the folder reopens them.
export interface OpenFilesRecord {
    paths: string[];
    active: string | null;
}

export type OpenFilesByFolder = Record<string, OpenFilesRecord>;

// Reopening more than this many tabs slows the start more than it helps.
export const MAX_REMEMBERED_FILES = 20;

// Builds a record from the open paths in tab order, without duplicates and within the limit.
export function openFilesRecord(paths: readonly string[], active: string | null): OpenFilesRecord {
    const unique = [...new Set(paths)].slice(0, MAX_REMEMBERED_FILES);
    return { paths: unique, active: active !== null && unique.includes(active) ? active : null };
}

/*
    Stores one folder's record and drops the records of folders that are no longer in the
    recent list, so the setting stays as small as that list.
*/
export function rememberOpenFiles(all: OpenFilesByFolder, folder: string, record: OpenFilesRecord, keptFolders: readonly string[]): OpenFilesByFolder {
    const next: OpenFilesByFolder = {};
    for (const kept of keptFolders) {
        const existing = kept === folder ? record : all[kept];
        if (existing !== undefined) {
            next[kept] = existing;
        }
    }
    return next;
}

// Reads the stored setting, ignoring anything malformed rather than failing the start.
export function parseOpenFiles(value: unknown): OpenFilesByFolder {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return {};
    }
    const parsed: OpenFilesByFolder = {};
    for (const [folder, entry] of Object.entries(value as Record<string, unknown>)) {
        if (typeof entry !== "object" || entry === null) {
            continue;
        }
        const { paths, active } = entry as Record<string, unknown>;
        if (!Array.isArray(paths)) {
            continue;
        }
        const stringPaths = paths.filter((path): path is string => typeof path === "string");
        parsed[folder] = openFilesRecord(stringPaths, typeof active === "string" ? active : null);
    }
    return parsed;
}
