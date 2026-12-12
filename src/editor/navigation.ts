import type { DocumentManager } from "../workspace/document-manager";
import type { EditorArea } from "./editor-area";

export interface TextLocation {
    path: string;
    // 1-based line and 0-based UTF-16 column, as search results and symbols report them.
    line: number;
    column: number;
    // Characters to select from the column; 0 places the cursor.
    length?: number;
}

// Opens a file and selects a line and column, clamped to what the file contains.
export async function openLocation(editors: EditorArea, documents: DocumentManager, target: TextLocation): Promise<void> {
    const session = await documents.open(target.path);
    const doc = session.doc;
    const line = doc.line(Math.min(Math.max(target.line, 1), doc.lines));
    const anchor = line.from + Math.min(Math.max(target.column, 0), line.length);
    const head = Math.min(anchor + (target.length ?? 0), line.to);
    await editors.openFile(target.path, { selection: { anchor, head } });
}
