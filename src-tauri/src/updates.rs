use serde::Serialize;

const GITHUB_PREFIX: &str = "https://github.com/";

// How this build can install an update it found.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Installer {
    // The signed updater replaces the app (Windows installer, AppImage, .deb).
    Native,
    // The Android app downloads the new APK and opens the system installer.
    Apk,
    // Only the release page can be opened, for an unsigned desktop build.
    ReleasePage,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSupport {
    pub current_version: String,
    // "owner/name" of the GitHub repository releases come from, if the build names one.
    pub repository: Option<String>,
    pub installer: Installer,
}

// Whether the release workflow put the updater's public key into this build's config.
pub fn updater_configured(config: &tauri::Config) -> bool {
    config
        .plugins
        .0
        .get("updater")
        .and_then(|updater| updater.get("pubkey"))
        .and_then(|key| key.as_str())
        .is_some_and(|key| !key.trim().is_empty())
}

// "https://github.com/owner/name" becomes "owner/name".
pub fn repository_slug(repository_url: &str) -> Option<String> {
    let rest = repository_url.strip_prefix(GITHUB_PREFIX)?.trim_end_matches('/');
    let rest = rest.strip_suffix(".git").unwrap_or(rest);
    let (owner, name) = rest.split_once('/')?;
    let valid = |part: &str| {
        !part.is_empty()
            && part
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
            && part != "."
            && part != ".."
    };
    (valid(owner) && valid(name)).then(|| format!("{owner}/{name}"))
}

/*
    Only plain addresses under the repository's own releases are accepted, so the frontend
    cannot make the app download from or open anything else.
*/
fn is_plain_url_under(url: &str, prefix: &str) -> bool {
    let Some(rest) = url.strip_prefix(prefix) else {
        return false;
    };
    !rest.is_empty()
        && !rest
            .split('/')
            .any(|segment| segment.is_empty() || segment == "." || segment == "..")
        && rest
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/' | '+'))
}

pub fn is_release_asset_url(repository: &str, url: &str) -> bool {
    is_plain_url_under(url, &format!("{GITHUB_PREFIX}{repository}/releases/download/"))
}

pub fn is_release_page_url(repository: &str, url: &str) -> bool {
    is_plain_url_under(url, &format!("{GITHUB_PREFIX}{repository}/releases/"))
}

// An APK name to save the download under: one plain file name ending in .apk.
pub fn is_apk_file_name(name: &str) -> bool {
    name.len() <= 200
        && name.ends_with(".apk")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '+'))
        && !name.starts_with('.')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_repository_slug() {
        assert_eq!(
            repository_slug("https://github.com/owner/name"),
            Some("owner/name".into())
        );
        assert_eq!(
            repository_slug("https://github.com/owner/name.git/"),
            Some("owner/name".into())
        );
        assert_eq!(repository_slug("https://gitlab.com/owner/name"), None);
        assert_eq!(repository_slug("https://github.com/owner"), None);
        assert_eq!(repository_slug("https://github.com/owner/na me"), None);
        assert_eq!(repository_slug("https://github.com/../name"), None);
    }

    #[test]
    fn accepts_only_this_repositorys_release_files() {
        let repo = "owner/name";
        assert!(is_release_asset_url(
            repo,
            "https://github.com/owner/name/releases/download/v1.2.0/Syntext_v1.2.0_android.apk"
        ));
        assert!(!is_release_asset_url(
            repo,
            "https://github.com/other/name/releases/download/v1/app.apk"
        ));
        assert!(!is_release_asset_url(
            repo,
            "http://github.com/owner/name/releases/download/v1/app.apk"
        ));
        assert!(!is_release_asset_url(
            repo,
            "https://github.com/owner/name/releases/download/../../x/app.apk"
        ));
        assert!(!is_release_asset_url(
            repo,
            "https://github.com/owner/name/releases/download/v1/app.apk?x=1"
        ));
        assert!(!is_release_asset_url(
            repo,
            "https://github.com/owner/name/releases/download/"
        ));
        assert!(!is_release_asset_url(
            repo,
            "https://github.com/owner/name/releases/download//app.apk"
        ));
    }

    #[test]
    fn accepts_only_this_repositorys_release_pages() {
        let repo = "owner/name";
        assert!(is_release_page_url(
            repo,
            "https://github.com/owner/name/releases/tag/v1.2.0"
        ));
        assert!(is_release_page_url(
            repo,
            "https://github.com/owner/name/releases/latest"
        ));
        assert!(!is_release_page_url(repo, "https://github.com/owner/name/issues"));
        assert!(!is_release_page_url(
            repo,
            "https://github.com/owner/name/releases/tag/v1#x"
        ));
    }

    #[test]
    fn checks_apk_file_names() {
        assert!(is_apk_file_name("Syntext_v1.2.0_android.apk"));
        assert!(!is_apk_file_name("../evil.apk"));
        assert!(!is_apk_file_name("app.exe"));
        assert!(!is_apk_file_name(".apk"));
    }

    #[test]
    fn needs_a_public_key_for_the_updater() {
        let mut config = tauri::Config::default();
        assert!(!updater_configured(&config));
        config
            .plugins
            .0
            .insert("updater".into(), serde_json::json!({ "pubkey": " " }));
        assert!(!updater_configured(&config));
        config
            .plugins
            .0
            .insert("updater".into(), serde_json::json!({ "pubkey": "abc" }));
        assert!(updater_configured(&config));
    }
}
