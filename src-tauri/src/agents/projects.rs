//! Project labels (`Organisation › Client › Project`) across all organisations,
//! and the trusted folders an agent can be started in.

use crate::orgs;
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectLabel {
    pub org_id: String,
    pub org_name: String,
    pub client_name: String,
    pub project_id: i64,
    pub project_name: String,
    pub folder: String,
}

/// Every project with a folder, in registry order.
#[derive(Clone, Debug, Default)]
pub struct FolderIndex(pub Vec<ProjectLabel>);

fn trim_slash(s: &str) -> &str {
    if s.len() > 1 {
        s.trim_end_matches('/')
    } else {
        s
    }
}

impl FolderIndex {
    /// The project whose folder is the longest path-component prefix of `cwd`;
    /// ties go to the first in index order.
    pub fn label_for(&self, cwd: &str) -> Option<ProjectLabel> {
        let cwd = trim_slash(cwd);
        let mut best: Option<(usize, &ProjectLabel)> = None;
        for l in &self.0 {
            let f = trim_slash(&l.folder);
            let hit = cwd == f
                || (cwd.starts_with(f) && (f.ends_with('/') || cwd[f.len()..].starts_with('/')));
            if hit && best.map_or(true, |(n, _)| f.len() > n) {
                best = Some((f.len(), l));
            }
        }
        best.map(|(_, l)| l.clone())
    }
}

fn org_projects(db: &Path, org_id: &str, org_name: &str) -> Option<Vec<ProjectLabel>> {
    let conn = Connection::open_with_flags(db, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    let mut stmt = conn
        .prepare(
            "SELECT p.id, p.name, c.name, p.folder_path FROM projects p \
             JOIN clients c ON c.id = p.client_id \
             WHERE p.folder_path IS NOT NULL AND p.folder_path != ''",
        )
        .ok()?;
    let rows = stmt
        .query_map([], |r| {
            Ok(ProjectLabel {
                org_id: org_id.to_string(),
                org_name: org_name.to_string(),
                project_id: r.get(0)?,
                project_name: r.get(1)?,
                client_name: r.get(2)?,
                folder: r.get(3)?,
            })
        })
        .ok()?;
    Some(rows.filter_map(Result::ok).collect())
}

pub fn load_index(app_dir: &Path) -> FolderIndex {
    let Ok(Some(reg)) = orgs::Registry::load(app_dir) else {
        return FolderIndex::default();
    };
    let mut all = Vec::new();
    for org in &reg.organisations {
        let db = orgs::org_dir(app_dir, &org.id).join(orgs::DB_FILE);
        if let Some(mut v) = org_projects(&db, &org.id, &org.name) {
            all.append(&mut v);
        }
    }
    FolderIndex(all)
}

/// Keys of `projects` whose value has `hasTrustDialogAccepted == true`.
pub fn trusted_folders(claude_json: &str) -> Vec<String> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(claude_json) else {
        return Vec::new();
    };
    v.get("projects")
        .and_then(|p| p.as_object())
        .map(|m| {
            m.iter()
                .filter(|(_, e)| {
                    e.get("hasTrustDialogAccepted").and_then(|b| b.as_bool()) == Some(true)
                })
                .map(|(k, _)| k.clone())
                .collect()
        })
        .unwrap_or_default()
}

/// Folders Claude Code has run in, trusted or not: it keeps one entry per folder. Only those
/// that still exist, without the worktrees agents make for themselves.
pub fn used_folders(claude_json: &str) -> Vec<String> {
    let v: serde_json::Value = serde_json::from_str(claude_json).unwrap_or_default();
    let Some(map) = v.get("projects").and_then(|p| p.as_object()) else {
        return Vec::new();
    };
    map.keys()
        .filter(|k| !k.contains("/.claude/worktrees/") && Path::new(k).is_dir())
        .cloned()
        .collect()
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StartFolder {
    pub path: String,
    pub label: Option<ProjectLabel>,
    /// Claude Code trusts it (itself or a folder above it). An untrusted one needs
    /// the person's yes (`trust_folder`) before an agent can start there.
    pub trusted: bool,
    /// It is the home folder: trusting it trusts every folder in it.
    pub home: bool,
}

fn covers(above: &str, folder: &str) -> bool {
    let (above, folder) = (trim_slash(above), trim_slash(folder));
    folder == above || (folder.starts_with(above) && (above.ends_with('/') || folder[above.len()..].starts_with('/')))
}

/// `path` with its symlinks resolved, as Claude Code sees a folder it is started in. A path that
/// cannot be resolved (it does not exist, or cannot be read) is kept as written.
fn resolved(path: &str) -> String {
    std::fs::canonicalize(path).map(|p| p.to_string_lossy().to_string()).unwrap_or_else(|_| path.to_string())
}

/// The root of the git repository `folder` is in, if any: the nearest folder at or above it
/// that holds `.git`. For a linked worktree (`.git` is a file naming `<root>/.git/worktrees/…`)
/// that sits inside the repository it belongs to, it is that repository's root. A linked worktree
/// outside its repository is its own root: trust given to the repository does not reach it.
fn repo_root(folder: &str) -> Option<String> {
    let at = Path::new(folder).ancestors().find(|a| a.join(".git").exists())?;
    let at_s = at.to_string_lossy().to_string();
    let main = std::fs::read_to_string(at.join(".git")).ok().and_then(|text| {
        let dir = text.lines().find_map(|l| l.strip_prefix("gitdir:"))?.trim().to_string();
        // No root before `/.git/worktrees/` names no repository: the folder is its own root.
        let end = dir.find("/.git/worktrees/").filter(|end| *end > 0)?;
        Some(resolved(&dir[..end]))
    });
    Some(main.filter(|root| covers(root, &at_s)).unwrap_or(at_s))
}

/// `folder` is trusted when it, or a folder above it, is: Claude Code's own rule (trust given
/// to a folder covers everything inside it). Inside a git repository Claude looks no higher than
/// the repository's root, so trust on a folder above a repository (the home folder) does not
/// cover it; a linked worktree inside its repository is covered by it. Symlinks in `folder` are
/// resolved first, so a linked folder is judged by where it really is.
pub fn is_trusted(trusted: &[String], folder: &str) -> bool {
    let folder = resolved(folder);
    let root = repo_root(&folder);
    trusted.iter().any(|t| {
        // In a repository: only trust given at its root or below counts.
        covers(t, &folder) && root.as_deref().map_or(true, |r| covers(r, t))
    })
}

/// Folders worth offering that Claude may not trust yet: the home folder, every linked
/// project folder, and the folder holding each trusted or linked folder (where a code
/// folder sits). Only folders inside `home` that exist.
fn suggestions(trusted: &[String], index: &FolderIndex, home: &Path) -> Vec<String> {
    let home_s = trim_slash(&home.to_string_lossy()).to_string();
    let inside = |p: &str| p == home_s || p.starts_with(&format!("{home_s}/"));
    let linked: Vec<String> = index.0.iter().map(|l| trim_slash(&l.folder).to_string()).collect();
    let mut out = vec![home_s.clone()];
    for f in trusted.iter().map(|t| trim_slash(t).to_string()).chain(linked.iter().cloned()) {
        if let Some(parent) = Path::new(&f).parent() {
            out.push(parent.to_string_lossy().to_string());
        }
    }
    out.extend(linked);
    out.retain(|p| inside(p) && Path::new(p).is_dir());
    out
}

/// Trusted folders first (linked ones by organisation, client, project, then the rest by
/// path), then the untrusted ones (home first, then by path): folders used before and
/// suggestions. No duplicates.
pub fn start_folders(
    trusted: Vec<String>,
    used: Vec<String>,
    index: &FolderIndex,
    home: Option<&Path>,
) -> Vec<StartFolder> {
    let extra = home.map(|h| suggestions(&trusted, index, h)).unwrap_or_default();
    let home_s = home.map(|h| trim_slash(&h.to_string_lossy()).to_string());
    let mut seen = std::collections::HashSet::new();
    let all: Vec<StartFolder> = trusted
        .iter()
        .cloned()
        .chain(used)
        .chain(extra)
        .filter(|p| seen.insert(trim_slash(p).to_string()))
        .map(|path| StartFolder {
            label: index.label_for(&path),
            trusted: is_trusted(&trusted, &path),
            home: home_s.as_deref() == Some(trim_slash(&path)),
            path,
        })
        .collect();
    let (yes, mut no): (Vec<_>, Vec<_>) = all.into_iter().partition(|f| f.trusted);
    let (mut linked, mut rest): (Vec<_>, Vec<_>) =
        yes.into_iter().partition(|f| f.label.is_some());
    linked.sort_by_key(|f| {
        let l = f.label.as_ref().unwrap();
        (l.org_name.clone(), l.client_name.clone(), l.project_name.clone(), f.path.clone())
    });
    rest.sort_by(|a, b| a.path.cmp(&b.path));
    no.sort_by_key(|f| (Some(trim_slash(&f.path).to_string()) != home_s, f.path.clone()));
    linked.extend(rest);
    linked.extend(no);
    linked
}

const LOCK_TRIES: u32 = 50;

/// Marks `folder` trusted in Claude Code's config (`projects[folder].hasTrustDialogAccepted`),
/// what Claude's own trust question does on Yes. Only after the person said yes in the app.
/// Takes Claude's lock (`<config>.lock`, a directory, as Claude Code does), reads the file
/// fresh, changes that one flag, and writes it back atomically keeping its permissions.
/// Hands back the folder as written (absolute, symlinks resolved).
pub fn trust_folder(config: &Path, folder: &str) -> Result<String, String> {
    if !Path::new(folder).is_absolute() {
        return Err("Folder must be an absolute path".into());
    }
    let dir = std::fs::canonicalize(folder).map_err(|_| "Folder not found".to_string())?;
    if !dir.is_dir() {
        return Err("Not a folder".into());
    }
    let key = dir.to_string_lossy().to_string();
    let name = config.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let lock = config.with_file_name(format!("{name}.lock"));
    let mut tries = 0;
    while std::fs::create_dir(&lock).is_err() {
        tries += 1;
        if tries >= LOCK_TRIES {
            return Err("Claude Code is saving its settings: try again".into());
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    let result = set_trust_flag(config, &key);
    let _ = std::fs::remove_dir(&lock);
    result.map(|_| key)
}

fn set_trust_flag(config: &Path, key: &str) -> Result<(), String> {
    let raw = match std::fs::read_to_string(config) {
        Ok(s) => s,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => "{}".into(),
        Err(e) => return Err(format!("Couldn't read Claude's settings: {e}")),
    };
    let mut v: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|_| "Claude's settings file is not valid JSON".to_string())?;
    let root = v.as_object_mut().ok_or("Claude's settings file is not a JSON object")?;
    let projects = root
        .entry("projects")
        .or_insert_with(|| serde_json::json!({}))
        .as_object_mut()
        .ok_or("Claude's settings: \"projects\" is not an object")?;
    let entry = projects
        .entry(key.to_string())
        .or_insert_with(|| serde_json::json!({}))
        .as_object_mut()
        .ok_or("Claude's settings: the folder's entry is not an object")?;
    entry.insert("hasTrustDialogAccepted".into(), serde_json::Value::Bool(true));
    let json = serde_json::to_string_pretty(&v).map_err(|e| e.to_string())?;
    write_keeping_mode(config, &format!("{json}\n"))
}

/// Atomic write (temp file + rename) that keeps the file's permissions: Claude's config
/// is private (0600), a plain write would leave the new file readable by others.
fn write_keeping_mode(path: &Path, contents: &str) -> Result<(), String> {
    use std::io::Write;
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    let mode = std::fs::metadata(path).map(|m| m.permissions().mode() & 0o777).unwrap_or(0o600);
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let tmp = path.with_file_name(format!("{name}.sm-{}.tmp", std::process::id()));
    let write = || -> std::io::Result<()> {
        let mut f =
            std::fs::OpenOptions::new().write(true).create_new(true).mode(mode).open(&tmp)?;
        f.set_permissions(std::fs::Permissions::from_mode(mode))?;
        f.write_all(contents.as_bytes())?;
        f.sync_all()?;
        std::fs::rename(&tmp, path)
    };
    write().map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("Couldn't save Claude's settings: {e}")
    })
}

/// `<home>/.claude.json`, read fresh (read-only); empty when there is none.
fn read_config(home: &Path) -> String {
    std::fs::read_to_string(home.join(".claude.json")).unwrap_or_default()
}

pub fn read_trusted(home: &Path) -> Vec<String> {
    trusted_folders(&read_config(home))
}

/// Whether Claude Code trusts `folder`. Reads Claude's config and `folder` only, never the other
/// folders in it: a folder under Documents makes macOS ask, and the call waits for the answer.
pub fn folder_trusted(home: &Path, folder: &str) -> bool {
    is_trusted(&read_trusted(home), folder)
}

#[tauri::command]
pub async fn agents_folder_trusted(
    state: tauri::State<'_, super::AgentsState>,
    folder: String,
) -> Result<bool, String> {
    super::actions::switched_on(&state)?;
    super::pty::blocking(move || Ok(folder_trusted(&super::actions::home_dir(), &folder))).await
}

/// Looks at every folder Claude knows and every linked one, so it can wait on a macOS question
/// (Documents, Desktop, a network volume): on the blocking pool, never on the async runtime.
#[tauri::command]
pub async fn agents_start_folders(
    state: tauri::State<'_, super::AgentsState>,
) -> Result<Vec<StartFolder>, String> {
    super::actions::switched_on(&state)?;
    let app_dir = state.app_dir.clone();
    super::pty::blocking(move || {
        let home = super::actions::home_dir();
        let home_opt = (!home.as_os_str().is_empty()).then_some(home.as_path());
        let config = read_config(&home);
        let index = load_index(&app_dir);
        Ok(start_folders(trusted_folders(&config), used_folders(&config), &index, home_opt))
    })
    .await
}

/// Trusts `folder` for Claude Code, after the person confirmed it in the app.
#[tauri::command]
pub async fn agents_trust_folder(
    state: tauri::State<'_, super::AgentsState>,
    folder: String,
) -> Result<String, String> {
    super::actions::switched_on(&state)?;
    let home = std::env::var_os("HOME").map(std::path::PathBuf::from).ok_or("No home folder")?;
    super::pty::blocking(move || trust_folder(&home.join(".claude.json"), &folder)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("sm-agents-proj-{nanos}-{name}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    type Spec<'a> = &'a [(&'a str, &'a [(&'a str, &'a str, &'a str)])];

    /// Registry with the given orgs in order; each org is (name, [(client, project, folder)]).
    fn make_app(name: &str, orgs_spec: Spec) -> std::path::PathBuf {
        let app = temp_dir(name);
        let mut reg = orgs::Registry::empty();
        for (org, projects) in orgs_spec {
            let id = reg.add(org, None).unwrap().id.clone();
            let dir = orgs::org_dir(&app, &id);
            std::fs::create_dir_all(&dir).unwrap();
            let conn = Connection::open(dir.join(orgs::DB_FILE)).unwrap();
            conn.execute_batch(
                "CREATE TABLE clients(id INTEGER PRIMARY KEY, name TEXT);
                 CREATE TABLE projects(id INTEGER PRIMARY KEY, name TEXT, client_id INTEGER, folder_path TEXT);",
            )
            .unwrap();
            for (i, (client, project, folder)) in projects.iter().enumerate() {
                let n = i as i64 + 1;
                conn.execute("INSERT INTO clients(id, name) VALUES (?1, ?2)", (n, client)).unwrap();
                let f: Option<&str> = if folder.is_empty() { None } else { Some(folder) };
                conn.execute(
                    "INSERT INTO projects(id, name, client_id, folder_path) VALUES (?1, ?2, ?1, ?3)",
                    (n, project, f),
                )
                .unwrap();
            }
        }
        reg.save(&app).unwrap();
        app
    }

    #[test]
    fn label_exact_and_child() {
        let app = make_app("exact", &[("Studio", &[("Acme", "Site", "/a/b/")])]);
        let idx = load_index(&app);
        let l = idx.label_for("/a/b").unwrap();
        assert_eq!(
            (l.org_name.as_str(), l.client_name.as_str(), l.project_name.as_str()),
            ("Studio", "Acme", "Site")
        );
        assert_eq!(idx.label_for("/a/b/c/d").unwrap().project_name, "Site");
        assert_eq!(idx.label_for("/a/b/").unwrap().project_name, "Site");
    }

    #[test]
    fn no_match_for_sibling_prefix() {
        let app = make_app("sibling", &[("Studio", &[("Acme", "Site", "/a/b")])]);
        let idx = load_index(&app);
        assert_eq!(idx.label_for("/a/bc"), None);
        assert_eq!(idx.label_for("/a"), None);
    }

    #[test]
    fn nested_and_duplicate_folders() {
        let app = make_app(
            "nested",
            &[
                ("A", &[("c", "a-root", "/w"), ("c", "a-x", "/w/x")]),
                ("B", &[("c", "b-x", "/w/x")]),
            ],
        );
        let idx = load_index(&app);
        let xy = idx.label_for("/w/x/y").unwrap();
        assert_eq!((xy.org_name.as_str(), xy.project_name.as_str()), ("A", "a-x"));
        assert_eq!(idx.label_for("/w/z").unwrap().project_name, "a-root");
    }

    #[test]
    fn missing_db_skipped() {
        let app = make_app("missing", &[("A", &[("c", "p", "/a")]), ("B", &[("c", "q", "/b")])]);
        let reg = orgs::Registry::load(&app).unwrap().unwrap();
        let a = &reg.organisations[0].id;
        std::fs::remove_file(orgs::org_dir(&app, a).join(orgs::DB_FILE)).unwrap();
        let idx = load_index(&app);
        assert_eq!(idx.label_for("/a"), None);
        assert_eq!(idx.label_for("/b").unwrap().project_name, "q");
        assert!(load_index(&temp_dir("noreg")).0.is_empty());
    }

    #[test]
    fn empty_folder_ignored() {
        let app = make_app("empty", &[("A", &[("c", "p", "")])]);
        assert!(load_index(&app).0.is_empty());
    }

    #[test]
    fn trusted_folders_filters_flag() {
        let json = r#"{"projects":{"/t":{"hasTrustDialogAccepted":true},"/f":{"hasTrustDialogAccepted":false},"/n":{}}}"#;
        assert_eq!(trusted_folders(json), vec!["/t".to_string()]);
        assert!(trusted_folders("not json").is_empty());
        assert!(trusted_folders("{}").is_empty());
    }

    #[test]
    fn read_trusted_reads_home_file() {
        let home = temp_dir("home");
        assert!(read_trusted(&home).is_empty());
        std::fs::write(
            home.join(".claude.json"),
            r#"{"projects":{"/t":{"hasTrustDialogAccepted":true}}}"#,
        )
        .unwrap();
        assert_eq!(read_trusted(&home), vec!["/t".to_string()]);
    }

    #[test]
    fn one_folder_is_judged_by_claudes_config() {
        let home = temp_dir("onetrust");
        let folder = home.join("app/lead");
        std::fs::create_dir_all(&folder).unwrap();
        // Claude's config names real paths, as `prepare_folder` hands them back.
        let folder = std::fs::canonicalize(&folder).unwrap();
        let write = |key: &Path| {
            let v = serde_json::json!({ "projects": { key.to_string_lossy(): { "hasTrustDialogAccepted": true } } });
            std::fs::write(home.join(".claude.json"), v.to_string()).unwrap();
        };
        let f = folder.to_string_lossy().to_string();
        assert!(!folder_trusted(&home, &f), "no config");
        write(&folder.join("other"));
        assert!(!folder_trusted(&home, &f));
        write(&folder);
        assert!(folder_trusted(&home, &f));
        write(folder.parent().unwrap());
        assert!(folder_trusted(&home, &f), "a folder above covers it");
    }

    #[test]
    fn start_folders_linked_first() {
        let app = make_app("start", &[("Beta", &[("c", "p", "/lb")]), ("Alpha", &[("c", "p", "/la")])]);
        let idx = load_index(&app);
        let out =
            start_folders(vec!["/z".into(), "/lb/sub".into(), "/a".into(), "/la".into()], vec![], &idx, None);
        let paths: Vec<_> = out.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, vec!["/la", "/lb/sub", "/a", "/z"]);
        assert!(out[2].label.is_none());
        assert!(out.iter().all(|f| f.trusted));
    }

    #[test]
    fn trust_above_a_repository_does_not_cover_it() {
        let home = std::fs::canonicalize(temp_dir("repo-trust")).unwrap();
        let s = |p: &std::path::Path| p.to_string_lossy().to_string();
        let repo = home.join("code/repo");
        let sub = repo.join("docs");
        let plain = home.join("notes/a");
        let wt = repo.join(".claude/worktrees/w1");
        for d in [&sub, &plain, &wt, &repo.join(".git/worktrees/w1")] {
            std::fs::create_dir_all(d).unwrap();
        }
        std::fs::write(wt.join(".git"), format!("gitdir: {}\n", s(&repo.join(".git/worktrees/w1")))).unwrap();
        // Trust on the folder above: a plain folder is covered, a repository inside it is not.
        let above = vec![s(&home)];
        assert!(is_trusted(&above, &s(&plain)));
        assert!(!is_trusted(&above, &s(&repo)));
        assert!(!is_trusted(&above, &s(&sub)));
        assert!(!is_trusted(&above, &s(&wt)));
        // Trust on the repository covers its folders and its linked worktrees.
        let on_repo = vec![s(&home), s(&repo)];
        assert!(is_trusted(&on_repo, &s(&repo)));
        assert!(is_trusted(&on_repo, &s(&sub)));
        assert!(is_trusted(&on_repo, &s(&wt)));
        // Trust on a folder inside the repository covers that folder only.
        let inside = vec![s(&sub)];
        assert!(is_trusted(&inside, &s(&sub)));
        assert!(!is_trusted(&inside, &s(&repo)));
    }

    #[test]
    fn a_worktree_outside_its_repository_is_not_covered_by_it() {
        let home = std::fs::canonicalize(temp_dir("wt-outside")).unwrap();
        let s = |p: &std::path::Path| p.to_string_lossy().to_string();
        let repo = home.join("code/repo");
        let outside = home.join("elsewhere/w2");
        let sub = outside.join("docs");
        for d in [&sub, &repo.join(".git/worktrees/w2")] {
            std::fs::create_dir_all(d).unwrap();
        }
        std::fs::write(outside.join(".git"), format!("gitdir: {}\n", s(&repo.join(".git/worktrees/w2")))).unwrap();
        // Trust on the repository does not reach a worktree that sits outside it.
        assert!(!is_trusted(&[s(&repo)], &s(&outside)));
        assert!(!is_trusted(&[s(&repo)], &s(&sub)));
        // Nor does trust on a folder above the worktree: it is a repository of its own.
        assert!(!is_trusted(&[s(&home), s(&repo)], &s(&outside)));
        // Trust given to the worktree itself counts.
        assert!(is_trusted(&[s(&outside)], &s(&outside)));
        assert!(is_trusted(&[s(&outside)], &s(&sub)));
        // A `.git` file that names no repository root makes the folder its own root.
        let odd = home.join("odd");
        std::fs::create_dir_all(&odd).unwrap();
        std::fs::write(odd.join(".git"), "gitdir: /.git/worktrees/x\n").unwrap();
        assert!(!is_trusted(&[s(&home)], &s(&odd)));
        assert!(is_trusted(&[s(&odd)], &s(&odd)));
    }

    #[cfg(unix)]
    #[test]
    fn a_symlinked_folder_is_judged_by_where_it_really_is() {
        let home = std::fs::canonicalize(temp_dir("symlink-trust")).unwrap();
        let s = |p: &std::path::Path| p.to_string_lossy().to_string();
        let repo = home.join("code/repo");
        let sub = repo.join("docs");
        let plain = home.join("plain");
        std::fs::create_dir_all(repo.join(".git")).unwrap();
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::create_dir_all(&plain).unwrap();
        // A link in a plain trusted folder that leads into a repository nobody trusted.
        let link = plain.join("link");
        std::os::unix::fs::symlink(&sub, &link).unwrap();
        assert!(!is_trusted(&[s(&plain)], &s(&link)), "the repository behind the link is not trusted");
        assert!(is_trusted(&[s(&repo)], &s(&link)), "trust on the real repository covers the link");
        // A folder that cannot be resolved keeps its written path.
        assert!(is_trusted(&[s(&plain)], &s(&plain.join("not-there"))));
    }

    #[test]
    fn trust_covers_subfolders_only() {
        let t = vec!["/a/b".to_string(), "/c/".to_string()];
        assert!(is_trusted(&t, "/a/b"));
        assert!(is_trusted(&t, "/a/b/"));
        assert!(is_trusted(&t, "/a/b/x/y"));
        assert!(is_trusted(&t, "/c/d"));
        assert!(!is_trusted(&t, "/a"));
        assert!(!is_trusted(&t, "/a/bc"));
    }

    #[test]
    fn start_folders_suggests_home_and_parents() {
        let home = std::fs::canonicalize(temp_dir("sugg")).unwrap();
        let h = home.to_string_lossy().to_string();
        for d in ["Code/repo", "Code/other", "Clients/acme"] {
            std::fs::create_dir_all(home.join(d)).unwrap();
        }
        let linked = format!("{h}/Clients/acme");
        let app = make_app("sugg-app", &[("Studio", &[("Acme", "Site", linked.as_str())])]);
        let idx = load_index(&app);
        let trusted = vec![format!("{h}/Code/repo"), "/elsewhere/x".to_string()];
        let out = start_folders(trusted, vec![], &idx, Some(&home));
        let rows: Vec<_> = out.iter().map(|f| (f.path.clone(), f.trusted)).collect();
        assert_eq!(
            rows,
            vec![
                ("/elsewhere/x".to_string(), true),
                (format!("{h}/Code/repo"), true),
                (h.clone(), false),
                (format!("{h}/Clients"), false),
                (format!("{h}/Clients/acme"), false),
                (format!("{h}/Code"), false),
            ]
        );
        assert_eq!(out[4].label.as_ref().unwrap().project_name, "Site");
        assert!(out[2].home);
        assert_eq!(out.iter().filter(|f| f.home).count(), 1);
    }

    #[test]
    fn start_folders_offer_folders_used_before() {
        let home = std::fs::canonicalize(temp_dir("used")).unwrap();
        let h = home.to_string_lossy().to_string();
        for d in ["Notes/plan", "Code/repo/.claude/worktrees/w1", "Other/old"] {
            std::fs::create_dir_all(home.join(d)).unwrap();
        }
        // Claude records every folder it ran in; trust sits on the folder above the first.
        let json = format!(
            r#"{{"projects":{{"{h}/Notes":{{"hasTrustDialogAccepted":true}},
                "{h}/Notes/plan":{{"hasTrustDialogAccepted":false}},"{h}/Other/old":{{}},
                "{h}/Code/repo/.claude/worktrees/w1":{{}},"{h}/gone":{{}}}}}}"#
        );
        let trusted = trusted_folders(&json);
        let out = start_folders(trusted, used_folders(&json), &FolderIndex::default(), Some(&home));
        let find = |p: &str| out.iter().find(|f| f.path == format!("{h}/{p}")).map(|f| f.trusted);
        assert_eq!(find("Notes/plan"), Some(true), "covered by the trusted folder above it");
        assert_eq!(find("Other/old"), Some(false), "offered, and trusted only after a yes");
        assert_eq!(find("Code/repo/.claude/worktrees/w1"), None, "an agent's worktree is not a place to start");
        assert_eq!(find("gone"), None, "a deleted folder is not offered");
        assert!(used_folders("not json").is_empty());
    }

    #[test]
    fn trust_folder_sets_flag_keeps_rest_and_mode() {
        use std::os::unix::fs::PermissionsExt;
        let home = temp_dir("trust");
        let cfg = home.join(".claude.json");
        std::fs::write(
            &cfg,
            r#"{"zeta":1,"projects":{"/other":{"hasTrustDialogAccepted":true,"allowedTools":["x"]}},"alpha":2}"#,
        )
        .unwrap();
        std::fs::set_permissions(&cfg, std::fs::Permissions::from_mode(0o600)).unwrap();
        let folder = home.join("Code");
        std::fs::create_dir_all(&folder).unwrap();
        let key = trust_folder(&cfg, folder.to_str().unwrap()).unwrap();
        assert_eq!(key, std::fs::canonicalize(&folder).unwrap().to_string_lossy());
        let raw = std::fs::read_to_string(&cfg).unwrap();
        assert!(raw.find("\"zeta\"").unwrap() < raw.find("\"alpha\"").unwrap(), "key order kept");
        let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(v["projects"][&key]["hasTrustDialogAccepted"], true);
        assert_eq!(v["projects"]["/other"]["allowedTools"][0], "x");
        assert_eq!(read_trusted(&home).len(), 2);
        assert_eq!(std::fs::metadata(&cfg).unwrap().permissions().mode() & 0o777, 0o600);
        assert!(!home.join(".claude.json.lock").exists());
    }

    #[test]
    fn trust_folder_refuses_bad_input() {
        let home = temp_dir("trust-bad");
        let cfg = home.join(".claude.json");
        assert!(trust_folder(&cfg, "relative/path").is_err());
        assert!(trust_folder(&cfg, "/no/such/folder/anywhere").is_err());
        let file = home.join("f.txt");
        std::fs::write(&file, "x").unwrap();
        assert!(trust_folder(&cfg, file.to_str().unwrap()).is_err());
        std::fs::write(&cfg, "not json").unwrap();
        assert!(trust_folder(&cfg, home.to_str().unwrap()).is_err());
        assert_eq!(std::fs::read_to_string(&cfg).unwrap(), "not json");
        assert!(!home.join(".claude.json.lock").exists());
    }

    #[test]
    fn trust_folder_waits_for_claude_lock() {
        let home = temp_dir("trust-lock");
        let cfg = home.join(".claude.json");
        std::fs::create_dir(home.join(".claude.json.lock")).unwrap();
        assert!(trust_folder(&cfg, home.to_str().unwrap()).unwrap_err().contains("try again"));
        assert!(!cfg.exists());
    }
}
