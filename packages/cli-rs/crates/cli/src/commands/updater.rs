use super::upgrade::version::Version;
use crate::help::{ARTIFACT, CHANNEL, VERSION};
use opencode_api::transport::{fetch, http_client};
use opencode_local::paths::Paths;
use opencode_util::bundle;
use opencode_util::path::{Flavor, realpath};
use serde::Deserialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};
use std::time::Duration;
use tokio::process::Command;

pub enum Check {
    Available(String),
    Unavailable(String),
}

const CHECK_TIMEOUT: Duration = Duration::from_secs(10);
const WINGET_TIMEOUT: Duration = Duration::from_secs(60);
const WINGET_PACKAGE: &str = "Anomaly.OpenCode";
const WINGET_ARGS: &[&str] = &[
    "search",
    "--id",
    WINGET_PACKAGE,
    "--exact",
    "--source",
    "winget",
    "--accept-source-agreements",
    "--disable-interactivity",
];
const SOURCE_MSG: &str =
    "This build runs from a source checkout. Use an installed OpenCode release to check for updates.";
const PREVIEW_MSG: &str = "Run `opencode-native upgrade` to update this preview build.";
const UNKNOWN_MSG: &str =
    "Could not detect the installation method. Update with your package manager or download the latest release.";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum InstallKind {
    Npm,
    HomebrewCore,
    HomebrewTap,
    Winget,
    Managed { name: &'static str, command: &'static str },
}

#[derive(Debug, PartialEq, Eq)]
enum Availability {
    Ready { kind: InstallKind, sibling: PathBuf },
    Unavailable(&'static str),
}

struct Release {
    version: String,
    package: String,
}

#[derive(Deserialize)]
struct ReleaseBody {
    version: Option<String>,
    metadata: Option<ReleaseMetadata>,
    versions: Option<FormulaVersions>,
}

#[derive(Deserialize)]
struct ReleaseMetadata {
    package: Option<String>,
}

#[derive(Deserialize)]
struct FormulaVersions {
    stable: Option<String>,
}

pub async fn check_once(paths: &Paths) -> Result<Option<Check>, String> {
    let kind = match resolve_availability(&paths.home) {
        Availability::Ready { kind, .. } => kind,
        Availability::Unavailable(message) => return Ok(Some(Check::Unavailable(message.to_owned()))),
    };
    let release = fetch_latest(kind).await?;
    if parse_release(&release.version).is_none() {
        return Err(format!("Invalid version: {}", release.version));
    }
    if let InstallKind::Managed { name, command } = kind {
        if !has_update(VERSION, &release.version) {
            return Ok(None);
        }
        let message =
            format!("OpenCode is managed by {name}. Update it with {command}{}@{}", release.package, release.version);
        return Ok(Some(Check::Unavailable(message)));
    }
    Ok(has_update(VERSION, &release.version).then_some(Check::Available(release.version)))
}

fn resolve_availability(home: &Path) -> Availability {
    let exe = bundle::executable();
    let has_marker = exe.and_then(Path::parent).is_some_and(|dir| dir.join(bundle::VERSION_FILE).exists());
    let sibling = bundle::unified_server();
    availability_for(VERSION, CHANNEL, exe, home, sibling, has_marker)
}

fn availability_for(
    version: &str,
    channel: &str,
    exe: Option<&Path>,
    home: &Path,
    sibling: Option<PathBuf>,
    has_marker: bool,
) -> Availability {
    if version == "local" {
        return Availability::Unavailable(SOURCE_MSG);
    }
    // Check preview markers before `channel == "local"` because preview releases omit `OPENCODE_CHANNEL`.
    if sibling.is_none() && has_marker {
        return Availability::Unavailable(PREVIEW_MSG);
    }
    if channel == "local" {
        return Availability::Unavailable(SOURCE_MSG);
    }
    let Some((sibling, exe)) = sibling.zip(exe) else { return Availability::Unavailable(UNKNOWN_MSG) };
    match classify(exe, home) {
        Some(kind) => Availability::Ready { kind, sibling },
        None => Availability::Unavailable(UNKNOWN_MSG),
    }
}

fn classify(executable: &Path, home: &Path) -> Option<InstallKind> {
    let suffix = if cfg!(windows) { ".exe" } else { "" };
    if ["opencode", "opencode-native"].into_iter().any(|name| {
        let candidate = home.join(".opencode").join("bin").join(format!("{name}{suffix}"));
        let resolved = realpath(&candidate).unwrap_or(candidate);
        paths_equal(executable, &resolved)
    }) {
        return Some(InstallKind::Npm);
    }
    let text = executable.to_string_lossy();
    let parts: Vec<&str> = text.split(['/', '\\']).collect();
    let inner = parts.get(1..).unwrap_or_default();
    for window in inner.windows(3) {
        if window[0] == "Cellar" && !window[2].is_empty() {
            match window[1] {
                "opencode" => return Some(InstallKind::HomebrewCore),
                "opencode-beta" | "opencode-v2" => return Some(InstallKind::HomebrewTap),
                _ => {}
            }
        }
        if window[0].eq_ignore_ascii_case("winget")
            && window[1].eq_ignore_ascii_case("packages")
            && window[2].to_ascii_lowercase().starts_with("anomaly.opencode_")
        {
            return Some(InstallKind::Winget);
        }
    }
    if !is_npm_package(executable) {
        return None;
    }
    if inner.windows(4).any(|w| w[0] == "tools" && w[1] == "image" && w[2] == "packages" && !w[3].is_empty()) {
        return Some(InstallKind::Managed { name: "Volta", command: "volta install " });
    }
    if inner.windows(3).any(|w| w[0] == "installs" && w[1].starts_with("npm-") && w[1].len() > 4 && !w[2].is_empty()) {
        return Some(InstallKind::Managed { name: "mise", command: "mise use -g npm:" });
    }
    Some(InstallKind::Npm)
}

fn is_npm_package(executable: &Path) -> bool {
    let Some(dir) = executable.parent().and_then(Path::parent) else { return false };
    let Ok(text) = std::fs::read_to_string(dir.join("package.json")) else { return false };
    let Ok(manifest) = serde_json::from_str::<Value>(&text) else { return false };
    let Some(name) = manifest.get("name").and_then(Value::as_str) else { return false };
    if !matches!(name, "@opencode/cli" | "@opencode/cli-node" | "@opencode-ai/cli" | "@opencode-ai/cli-node") {
        return false;
    }
    let Some(bins) = manifest.get("bin").and_then(Value::as_object) else { return false };
    let dir_text = dir.to_string_lossy();
    bins.values().filter_map(Value::as_str).any(|bin| {
        let resolved =
            realpath(&dir.join(bin)).unwrap_or_else(|| PathBuf::from(Flavor::NATIVE.join(&[&dir_text, bin])));
        paths_equal(&resolved, executable)
    })
}

fn paths_equal(left: &Path, right: &Path) -> bool {
    if cfg!(windows) {
        match (left.to_str(), right.to_str()) {
            (Some(a), Some(b)) => a.eq_ignore_ascii_case(b),
            _ => left == right,
        }
    } else {
        left == right
    }
}

async fn fetch_latest(kind: InstallKind) -> Result<Release, String> {
    if kind == InstallKind::Winget {
        return fetch_winget().await;
    }
    let core = kind == InstallKind::HomebrewCore;
    let url = if core {
        opencode_api::js::parse_url("https://formulae.brew.sh/api/formula/opencode.json")
    } else {
        let distribution = if kind == InstallKind::HomebrewTap { "homebrew" } else { "npm" };
        let channel = sanitize_channel(CHANNEL);
        opencode_api::js::parse_url("https://opencode.ai/update/api").map(|mut url| {
            url.path_segments_mut().expect("update URL is a base").extend([channel.as_str(), ARTIFACT, distribution]);
            url.query_pairs_mut().append_pair("current", VERSION);
            url
        })
    }
    .map_err(|error| error.to_string())?;
    let request = http_client().get(url).header(reqwest::header::USER_AGENT, format!("opencode-native/{VERSION}"));
    let body: ReleaseBody = tokio::time::timeout(CHECK_TIMEOUT, async {
        let response =
            fetch(request).await.map_err(|error| format!("Could not check for OpenCode updates: {error}"))?;
        if !response.status().is_success() {
            return Err(format!("Could not check for OpenCode updates: HTTP {}.", response.status().as_u16()));
        }
        response
            .json::<ReleaseBody>()
            .await
            .map_err(|error| format!("Could not read the OpenCode update information: {error}"))
    })
    .await
    .map_err(|_| "Could not check for OpenCode updates: request timed out.".to_owned())??;
    let version = if core { body.versions.and_then(|v| v.stable) } else { body.version };
    let package = if core { Some("opencode".to_owned()) } else { body.metadata.and_then(|m| m.package) };
    match (version.filter(|v| !v.is_empty()), package.filter(|p| !p.is_empty())) {
        (Some(version), Some(package)) => Ok(Release { version, package }),
        _ => Err("Could not read the OpenCode update information: incomplete release information.".to_owned()),
    }
}

async fn fetch_winget() -> Result<Release, String> {
    let output = tokio::time::timeout(
        WINGET_TIMEOUT,
        Command::new("winget")
            .args(WINGET_ARGS)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .output(),
    )
    .await
    .map_err(|_| "Could not check for OpenCode updates: winget timed out.".to_owned())?
    .map_err(|error| format!("Could not check for OpenCode updates: {error}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let version = output.status.success().then(|| parse_winget_version(&stdout)).flatten();
    match version {
        Some(version) => Ok(Release { version, package: WINGET_PACKAGE.to_owned() }),
        None => Err(format!("Could not check for OpenCode updates: {}", result_detail(&output))),
    }
}

fn parse_winget_version(stdout: &str) -> Option<String> {
    stdout.split(['\r', '\n']).find_map(|line| {
        let mut tokens = line.split_whitespace();
        tokens.find(|token| token.eq_ignore_ascii_case(WINGET_PACKAGE))?;
        tokens.next().filter(|token| parse_release(token).is_some()).map(str::to_owned)
    })
}

fn sanitize_channel(channel: &str) -> String {
    channel
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c.to_string()
            } else {
                "-".repeat(c.len_utf16())
            }
        })
        .collect()
}

fn parse_release(input: &str) -> Option<Version> {
    let trimmed = input.trim();
    if trimmed.len() > 256 || trimmed.starts_with("cli-rs-v") {
        return None;
    }
    Version::parse(trimmed)
}

fn has_update(current: &str, latest: &str) -> bool {
    matches!((parse_release(current), parse_release(latest)), (Some(current), Some(latest)) if current != latest)
}

fn result_detail(output: &Output) -> String {
    concise_detail(&String::from_utf8_lossy(&output.stderr))
        .or_else(|| concise_detail(&String::from_utf8_lossy(&output.stdout)))
        .unwrap_or_else(|| {
            let code = opencode_service::delegate::exit_code(output.status);
            format!("The command exited with code {code} without any error output.")
        })
}

fn concise_detail(input: &str) -> Option<String> {
    let stripped = opencode_cli::terminal_text(input).replace('\r', "\n");
    let lines: Vec<&str> =
        stripped.trim().split('\n').map(str::trim_end).filter(|line| !line.trim().is_empty()).collect();
    if lines.is_empty() {
        return None;
    }
    let start = lines.len().saturating_sub(12);
    let tail = lines[start..].join("\n");
    let count = tail.chars().count();
    let (detail, clipped) = if count > 2_000 {
        let kept: String = tail.chars().skip(count - 1_999).collect();
        (format!("…{kept}"), true)
    } else {
        (tail, false)
    };
    if start > 0 || clipped {
        Some(format!("{detail}\n\nOutput shortened to the last 12 lines."))
    } else {
        Some(detail)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn npm_fixture(root: &Path, segments: &[&str], name: &str) -> PathBuf {
        let pkg = segments.iter().fold(root.to_path_buf(), |path, part| path.join(part));
        let bin = pkg.join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        let exe_name = if cfg!(windows) { "opencode.exe" } else { "opencode" };
        let exe = bin.join(exe_name);
        std::fs::write(&exe, "").unwrap();
        std::fs::write(
            pkg.join("package.json"),
            serde_json::json!({ "name": name, "bin": { "opencode": format!("./bin/{exe_name}") } }).to_string(),
        )
        .unwrap();
        realpath(&exe).unwrap_or(exe)
    }

    #[test]
    fn classifies_install_methods() {
        let dir = opencode_util::temp::tempdir().unwrap();
        let home = dir.path().join("home");
        let suffix = if cfg!(windows) { ".exe" } else { "" };
        let curl = home.join(".opencode").join("bin").join(format!("opencode{suffix}"));
        let curl_native = home.join(".opencode").join("bin").join(format!("opencode-native{suffix}"));
        assert_eq!(classify(&curl, &home), Some(InstallKind::Npm));
        assert_eq!(classify(&curl_native, &home), Some(InstallKind::Npm));
        assert_eq!(
            classify(Path::new("/opt/homebrew/Cellar/opencode/2.0/bin/opencode"), &home),
            Some(InstallKind::HomebrewCore)
        );
        assert_eq!(
            classify(Path::new("/opt/homebrew/Cellar/opencode-beta/2.0/bin/opencode"), &home),
            Some(InstallKind::HomebrewTap)
        );
        assert_eq!(
            classify(
                Path::new(r"C:\Users\me\AppData\Local\Microsoft\WinGet\Packages\Anomaly.OpenCode_x\opencode.exe"),
                &home
            ),
            Some(InstallKind::Winget)
        );
        let npm = npm_fixture(dir.path(), &["lib", "node_modules", "@opencode", "cli"], "@opencode/cli");
        let volta = npm_fixture(dir.path(), &["tools", "image", "packages", "@opencode", "cli"], "@opencode/cli");
        let mise = npm_fixture(dir.path(), &["installs", "npm-opencode-ai-cli", "1", "pkg"], "@opencode-ai/cli");
        let other = npm_fixture(dir.path(), &["lib", "node_modules", "other"], "other");
        assert_eq!(classify(&npm, &home), Some(InstallKind::Npm));
        assert_eq!(classify(&volta, &home), Some(InstallKind::Managed { name: "Volta", command: "volta install " }));
        assert_eq!(classify(&mise, &home), Some(InstallKind::Managed { name: "mise", command: "mise use -g npm:" }));
        assert_eq!(classify(&other, &home), None);
    }

    #[test]
    fn decodes_channel_and_semver() {
        assert_eq!(sanitize_channel("latest"), "latest");
        assert_eq!(sanitize_channel("feat/a b:c😀"), "feat-a-b-c--");
        assert!(!has_update("2.0.0", "2.0.0+abc"));
        assert!(!has_update("v2.0.0", "2.0.0"));
        assert!(has_update("2.0.0", "2.1.0"));
        assert!(has_update("2.1.0", "2.0.0"));
        assert!(!has_update("local", "2.0.0"));
        assert!(!has_update("2.0.0", "cli-rs-v2.0.1"));
        assert_eq!(parse_winget_version("OpenCode Anomaly.OpenCode 2.3.4\n"), Some("2.3.4".to_owned()));
        assert_eq!(concise_detail("\x1b[31mboom\x1b[0m\r\n").as_deref(), Some("boom"));
    }

    #[test]
    fn gates_local_and_preview_availability() {
        let dir = Path::new("/tmp");
        assert_eq!(
            availability_for("local", "latest", None, dir, Some(dir.into()), false),
            Availability::Unavailable(SOURCE_MSG)
        );
        assert_eq!(
            availability_for("0.1.0-preview.5", "local", None, dir, None, true),
            Availability::Unavailable(PREVIEW_MSG)
        );
        assert_eq!(
            availability_for("2.0.0", "local", None, dir, Some(dir.into()), false),
            Availability::Unavailable(SOURCE_MSG)
        );
        assert_eq!(availability_for("2.0.0", "latest", None, dir, None, false), Availability::Unavailable(UNKNOWN_MSG));
    }
}
