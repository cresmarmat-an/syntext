/*
    Commands for .todo files. Syntext runs this file as a single ES module inside a sandboxed
    worker: it cannot import other files, use the network or touch the disk. Everything it can
    do goes through the `syntext` object passed to activate().
*/

const OPEN_MARK = "[ ]";
const DONE_MARK = "[x]";
const TASK_PATTERN = /^(\s*-\s+)\[( |x)\]/;

// Returns the start and end offsets of the line holding `offset`.
function lineBounds(text, offset) {
    const start = text.lastIndexOf("\n", offset - 1) + 1;
    const newline = text.indexOf("\n", offset);
    return { start, end: newline === -1 ? text.length : newline };
}

async function toggleTask(syntext) {
    const editor = await syntext.editor.getActive();
    if (editor === null || editor.languageId !== "todo") {
        await syntext.window.showMessage("Open a .todo file to toggle tasks.", "warning");
        return;
    }
    const { start, end } = lineBounds(editor.text, editor.selection.from);
    const line = editor.text.slice(start, end);
    const match = TASK_PATTERN.exec(line);
    if (match === null) {
        await syntext.window.showMessage("This line is not a task. Tasks look like: - [ ] Buy milk", "info");
        return;
    }
    const markStart = start + match[1].length;
    const replacement = match[2] === "x" ? OPEN_MARK : DONE_MARK;
    await syntext.editor.replaceRange(markStart, markStart + OPEN_MARK.length, replacement);
    // The mark keeps its length, so the cursor can stay where it was.
    await syntext.editor.setSelection(editor.selection.from, editor.selection.to);
}

async function countTasks(syntext) {
    const editor = await syntext.editor.getActive();
    if (editor === null || editor.languageId !== "todo") {
        await syntext.window.showMessage("Open a .todo file to count its tasks.", "warning");
        return;
    }
    let open = 0;
    let done = 0;
    for (const line of editor.text.split(/\r\n|\r|\n/)) {
        const match = TASK_PATTERN.exec(line);
        if (match === null) {
            continue;
        }
        if (match[2] === "x") {
            done += 1;
        } else {
            open += 1;
        }
    }
    await syntext.window.showMessage(`${open} open, ${done} done.`, "info");
}

export function activate(syntext) {
    syntext.commands.register("example.todo-list.toggleTask", () => toggleTask(syntext));
    syntext.commands.register("example.todo-list.countTasks", () => countTasks(syntext));
    syntext.log(`Todo Lists ready (extension API ${syntext.apiVersion}).`);
}
