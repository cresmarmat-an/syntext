import { describe, expect, it } from "vitest";
import { MAX_OUTPUT_ENTRIES, OutputLog } from "./output-log";

const FIXED_TIME_MS = 1_700_000_000_000;

describe("OutputLog", () => {
    it("records trimmed messages with their kind and time", () => {
        const log = new OutputLog(() => FIXED_TIME_MS);
        log.append("  saved  ", "info");
        expect(log.entries).toEqual([{ id: 1, kind: "info", message: "saved", time: FIXED_TIME_MS }]);
    });

    it("skips empty messages without notifying", () => {
        const log = new OutputLog();
        let changes = 0;
        log.onDidChange.on(() => changes++);
        log.append("   ", "error");
        expect(log.entries).toHaveLength(0);
        expect(log.unseenProblems).toBe(0);
        expect(changes).toBe(0);
    });

    it("counts warnings and errors as unseen until marked seen", () => {
        const log = new OutputLog();
        log.append("note", "info");
        log.append("careful", "warning");
        log.append("broken", "error");
        expect(log.unseenProblems).toBe(2);
        log.markSeen();
        expect(log.unseenProblems).toBe(0);
        expect(log.entries).toHaveLength(3);
    });

    it("drops the oldest entries past the limit", () => {
        const log = new OutputLog();
        for (let index = 0; index < MAX_OUTPUT_ENTRIES + 5; index++) {
            log.append(`message ${index}`, "info");
        }
        expect(log.entries).toHaveLength(MAX_OUTPUT_ENTRIES);
        expect(log.entries[0]?.message).toBe("message 5");
    });

    it("clears entries and the unseen count", () => {
        const log = new OutputLog();
        log.append("broken", "error");
        log.clear();
        expect(log.entries).toHaveLength(0);
        expect(log.unseenProblems).toBe(0);
    });
});
