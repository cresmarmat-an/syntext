import { errorMessage } from "../extensions/extension-service";
import type { SystemBackend, UpdateSupport } from "../platform/backend";
import { showChoice } from "../ui/modal";
import type { ToastAction } from "../ui/toast";
import { isNewerVersion } from "../core/versions";
import { isUpdateCheckDue, latestReleaseUrl, readRelease, type ReleaseInfo } from "./release-info";
import type { Settings } from "./settings";

export interface UpdateServiceDependencies {
    system: SystemBackend;
    settings: Settings;
    notify(message: string, kind: "info" | "warning" | "error"): void;
    // Asked before an update restarts Syntext, so unsaved files can be saved. False keeps it running.
    confirmRestart(): Promise<boolean>;
    // A notification with buttons, used for the launch check so it does not interrupt typing.
    offerInBackground(message: string, actions: readonly ToastAction[]): void;
}


type UpdateDecision = "later" | "notes" | "install";

/*
    Looks for a newer release on the repository's GitHub Releases page and offers to install
    it. Nothing is downloaded or installed until the user agrees.
*/
export class UpdateService {
    private checking = false;

    constructor(private readonly deps: UpdateServiceDependencies) {}

    // At launch: at most once a day, and only while the setting is on. Problems stay quiet.
    async checkOnLaunch(): Promise<void> {
        const { settings } = this.deps;
        if (!settings.get("checkForUpdates") || !isUpdateCheckDue(settings.get("lastUpdateCheck"), Date.now())) {
            return;
        }
        await this.check(false);
    }

    // From the command palette: says what it found, even when there is nothing new.
    checkNow(): Promise<void> {
        return this.check(true);
    }

    private async check(manual: boolean): Promise<void> {
        if (this.checking) {
            return;
        }
        this.checking = true;
        try {
            await this.runCheck(manual);
        } catch (error: unknown) {
            if (manual) {
                this.deps.notify(`Could not check for updates: ${errorMessage(error)}`, "error");
            } else {
                console.warn("The update check failed.", error);
            }
        } finally {
            this.checking = false;
        }
    }

    private async runCheck(manual: boolean): Promise<void> {
        const support = await this.deps.system.updateSupport();
        if (support === null || support.repository === null) {
            if (manual) {
                this.deps.notify("This build of Syntext cannot check for updates.", "info");
            }
            return;
        }
        // Recorded before asking GitHub, so a failing network is tried once a day, not on every launch.
        this.deps.settings.set("lastUpdateCheck", Date.now());
        const release = await fetchLatestRelease(support.repository);
        if (release === null || !isNewerVersion(release.tag, support.currentVersion)) {
            if (manual) {
                this.deps.notify(`Syntext ${support.currentVersion} is the latest version.`, "info");
            }
            return;
        }
        await this.offer(release, support, manual);
    }

    /*
        A check the user started asks in a dialog. The daily check at launch shows a notification
        with the same choices instead, so it never takes the keyboard from a file being edited.
    */
    private async offer(release: ReleaseInfo, support: UpdateSupport, manual: boolean): Promise<void> {
        const version = release.tag.replace(/^v/, "");
        const title = `Syntext ${version} is available`;
        const canInstall = support.installer === "native" || (support.installer === "apk" && release.apk !== null);
        const decisions: Array<{ label: string; value: UpdateDecision; primary: boolean }> = canInstall
            ? [
                  { label: "Later", value: "later", primary: false },
                  { label: "What's New", value: "notes", primary: false },
                  { label: "Install", value: "install", primary: true },
              ]
            : [
                  { label: "Later", value: "later", primary: false },
                  { label: "Open Release Page", value: "notes", primary: true },
              ];
        const message = canInstall ? installMessage(release, support) : `You have ${support.currentVersion}. Download the new version from the release page.`;
        if (!manual) {
            const actions = decisions
                .filter((decision) => decision.value !== "later")
                .map((decision) => ({ label: decision.label, primary: decision.primary, run: () => void this.act(decision.value, release, support) }));
            this.deps.offerInBackground(`${title}. ${message}`, actions);
            return;
        }
        const decision = await showChoice<UpdateDecision>(
            title,
            message,
            decisions.map((decision) => ({ label: decision.label, value: decision.value, kind: decision.primary ? "primary" : "default" })),
            "later",
        );
        await this.act(decision, release, support);
    }

    private async act(decision: UpdateDecision, release: ReleaseInfo, support: UpdateSupport): Promise<void> {
        try {
            if (decision === "notes") {
                await this.deps.system.openReleasePage(release.pageUrl);
            } else if (decision === "install") {
                await this.install(release, support);
            }
        } catch (error: unknown) {
            const failure = decision === "install" ? "The update could not be installed" : "The release page could not be opened";
            this.deps.notify(`${failure}: ${errorMessage(error)}`, "error");
        }
    }

    private async install(release: ReleaseInfo, support: UpdateSupport): Promise<void> {
        const { system, notify } = this.deps;
        if (support.installer === "apk" && release.apk !== null) {
            notify("Downloading the update. Android asks you to confirm the install when it is ready.", "info");
            await system.installApkUpdate(release.apk.url, release.apk.name);
            return;
        }
        if (!(await this.deps.confirmRestart())) {
            return;
        }
        notify("Downloading the update. Syntext restarts when it is installed.", "info");
        if (!(await system.installNativeUpdate())) {
            // The release has no update file for this system, so the page is the way to get it.
            notify("This release has no automatic update for this system, so its page is opening instead.", "warning");
            await system.openReleasePage(release.pageUrl);
        }
    }
}

function installMessage(release: ReleaseInfo, support: UpdateSupport): string {
    const current = `You have ${support.currentVersion}.`;
    if (support.installer === "native") {
        return `${current} Install the new version now? Syntext restarts when it is done.`;
    }
    if (release.apk?.debugSigned === true) {
        return `${current} This release is signed with a test key, so Android may refuse to install it over this app. If it does, uninstall Syntext first, which removes its settings, then install the new version.`;
    }
    return `${current} Download the new version and open Android's installer?`;
}

async function fetchLatestRelease(repository: string): Promise<ReleaseInfo | null> {
    const response = await fetch(latestReleaseUrl(repository), { headers: { Accept: "application/vnd.github+json" } });
    // GitHub answers 404 while the repository has no published release.
    if (response.status === 404) {
        return null;
    }
    if (!response.ok) {
        throw new Error(`GitHub answered ${response.status}.`);
    }
    return readRelease(await response.json(), repository);
}
