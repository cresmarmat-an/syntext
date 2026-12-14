import { afterEach, describe, expect, it, vi } from "vitest";
import type { SystemBackend, UpdateSupport } from "../platform/backend";
import { Settings } from "./settings";
import type { ToastAction } from "../ui/toast";
import { UpdateService } from "./update-service";

const REPOSITORY = "owner/syntext";

class MemoryStorage {
    private readonly items = new Map<string, string>();
    getItem(key: string): string | null {
        return this.items.get(key) ?? null;
    }
    setItem(key: string, value: string): void {
        this.items.set(key, value);
    }
}

function releaseResponse(tag: string): Response {
    const body = { tag_name: tag, html_url: `https://github.com/${REPOSITORY}/releases/tag/${tag}`, assets: [] };
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

function createService(support: UpdateSupport, openReleasePage: () => Promise<void> = async () => {}) {
    const offers: Array<{ message: string; actions: readonly ToastAction[] }> = [];
    const notices: string[] = [];
    const system = { updateSupport: async () => support, openReleasePage } as unknown as SystemBackend;
    const service = new UpdateService({
        system,
        settings: new Settings(new MemoryStorage() as unknown as Storage),
        notify: (message) => notices.push(message),
        confirmRestart: async () => true,
        offerInBackground: (message, actions) => offers.push({ message, actions }),
    });
    return { service, offers, notices };
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("UpdateService at launch", () => {
    it("offers a newer release in a notification instead of a dialog", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => releaseResponse("v0.2.0")));
        const { service, offers } = createService({ currentVersion: "0.1.3", repository: REPOSITORY, installer: "native" });
        await service.checkOnLaunch();
        expect(offers).toHaveLength(1);
        expect(offers[0]?.message).toContain("Syntext 0.2.0 is available");
        expect(offers[0]?.actions.map((action) => action.label)).toEqual(["What's New", "Install"]);
    });

    it("stays quiet when the installed version is the latest", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => releaseResponse("v0.1.3")));
        const { service, offers, notices } = createService({ currentVersion: "0.1.3", repository: REPOSITORY, installer: "native" });
        await service.checkOnLaunch();
        expect(offers).toHaveLength(0);
        expect(notices).toHaveLength(0);
    });

    it("says the release page failed to open, not that an install failed", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => releaseResponse("v0.2.0")));
        const { service, offers, notices } = createService({ currentVersion: "0.1.3", repository: REPOSITORY, installer: "releasePage" }, async () => {
            throw new Error("no browser");
        });
        await service.checkOnLaunch();
        offers[0]?.actions[0]?.run();
        await vi.waitFor(() => expect(notices).toEqual(["The release page could not be opened: no browser"]));
    });
});
