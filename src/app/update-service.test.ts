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

const services: UpdateService[] = [];

function createService(support: UpdateSupport, openReleasePage: () => Promise<void> = async () => {}) {
    const offers: Array<{ message: string; actions: readonly ToastAction[] }> = [];
    const notices: string[] = [];
    const system = { updateSupport: async () => support, openReleasePage } as unknown as SystemBackend;
    const settings = new Settings(new MemoryStorage() as unknown as Storage);
    const service = new UpdateService({
        system,
        settings,
        notify: (message) => notices.push(message),
        confirmRestart: async () => true,
        offerInBackground: (message, actions) => offers.push({ message, actions }),
    });
    services.push(service);
    return { service, settings, offers, notices };
}

afterEach(() => {
    for (const service of services.splice(0)) {
        service.dispose();
    }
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

describe("UpdateService install button", () => {
    it("remembers a newer release, even when the daily notification is not due", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => releaseResponse("v0.2.0")));
        const { service, settings, offers } = createService({ currentVersion: "0.1.3", repository: REPOSITORY, installer: "native" });
        settings.set("lastUpdateCheck", Date.now());
        const changes = vi.fn();
        service.onDidChangeAvailable.on(changes);
        await service.checkOnLaunch();
        expect(offers).toHaveLength(0);
        expect(service.availableVersion).toBe("0.2.0");
        expect(changes).toHaveBeenCalledTimes(1);
    });

    it("has nothing to install when the installed version is the latest", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => releaseResponse("v0.1.3")));
        const { service, notices } = createService({ currentVersion: "0.1.3", repository: REPOSITORY, installer: "native" });
        await service.checkNow();
        expect(service.availableVersion).toBeNull();
        expect(notices).toEqual(["Syntext 0.1.3 is the latest version."]);
    });

    it("does not look at launch while the setting is off", async () => {
        const fetchRelease = vi.fn(async () => releaseResponse("v0.2.0"));
        vi.stubGlobal("fetch", fetchRelease);
        const { service, settings } = createService({ currentVersion: "0.1.3", repository: REPOSITORY, installer: "native" });
        settings.set("checkForUpdates", false);
        await service.checkOnLaunch();
        expect(fetchRelease).not.toHaveBeenCalled();
        expect(service.availableVersion).toBeNull();
    });
});
