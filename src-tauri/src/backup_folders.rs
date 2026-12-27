//! Backup folders picked in Settings, allowed again at every launch.
//!
//! The folder dialog lets the window reach a picked folder until the app
//! quits. A backup folder is used at every launch, so each one picked is kept
//! here and allowed at startup. The list is a dotfile: the file-system scope
//! never matches a name with a leading dot, so the window can't write itself
//! a new folder, only ask to keep one it was just given by the dialog.

use std::path::{Path, PathBuf};
use tauri_plugin_fs::FsExt;

const FILE: &str = ".backup-folders.json";

/// The kept folders; none when the file is missing or unreadable.
fn read(app_dir: &Path) -> Vec<PathBuf> {
    let list: Vec<PathBuf> = std::fs::read_to_string(app_dir.join(FILE))
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    list.into_iter().filter(|p| keepable(p)).collect()
}

/// An absolute folder with no "..", and not the whole disk.
fn keepable(folder: &Path) -> bool {
    folder.is_absolute()
        && folder.parent().is_some()
        && !folder.components().any(|c| c == std::path::Component::ParentDir)
}

/// Keep `folder`, if the window may already reach it (`allowed`).
fn keep(app_dir: &Path, folder: &Path, allowed: impl Fn(&Path) -> bool) -> Result<(), String> {
    if !keepable(folder) || !allowed(folder) {
        return Err(format!("{} can't be kept as a backup folder", folder.display()));
    }
    let mut list = read(app_dir);
    if list.iter().any(|p| p == folder) {
        return Ok(());
    }
    list.push(folder.to_path_buf());
    let json = serde_json::to_string_pretty(&list).map_err(|e| e.to_string())?;
    crate::agent_access::write_atomic(&app_dir.join(FILE), &format!("{json}\n"))
}

/// Startup: let the window reach every kept folder again.
pub fn allow_kept(app: &tauri::AppHandle, app_dir: &Path) {
    for folder in read(app_dir) {
        if let Err(e) = app.fs_scope().allow_directory(&folder, true) {
            log::warn!("backup folder not allowed again: {e}");
        }
    }
}

/// Keep a backup folder the user just picked, for the next launches.
#[tauri::command]
pub fn keep_backup_folder(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let app_dir = crate::app_data_dir(&app)?;
    let scope = app.fs_scope();
    keep(&app_dir, Path::new(&path), |p| scope.is_allowed(p))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("sm-backup-folders-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_picked_folder_is_kept_once() {
        let dir = tmp("kept");
        for p in ["/Volumes/Backup/Studio", "/Volumes/Backup/Studio", "/Users/Shared/b"] {
            keep(&dir, Path::new(p), |_| true).unwrap();
        }
        assert_eq!(read(&dir), [PathBuf::from("/Volumes/Backup/Studio"), PathBuf::from("/Users/Shared/b")]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_folder_the_window_may_not_reach_is_refused() {
        let dir = tmp("refused");
        assert!(keep(&dir, Path::new("/Users/Shared/b"), |_| false).is_err());
        for p in ["/", "relative/dir", "/Volumes/Backup/../.."] {
            assert!(keep(&dir, Path::new(p), |_| true).is_err(), "{p}");
        }
        assert!(read(&dir).is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_unreadable_list_or_a_bad_entry_allows_nothing() {
        let dir = tmp("bad");
        std::fs::write(dir.join(FILE), "not json").unwrap();
        assert!(read(&dir).is_empty());
        std::fs::write(dir.join(FILE), r#"["/", "x", "/Users/Shared/b"]"#).unwrap();
        assert_eq!(read(&dir), [PathBuf::from("/Users/Shared/b")]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// The real scope: a kept folder and what is inside it answer again after
    /// a relaunch, and the window can't reach the list itself.
    #[test]
    fn a_relaunch_allows_the_kept_folder_and_never_the_list() {
        let dir = tmp("scope");
        let folder = tmp("scope-target");
        keep(&dir, &folder, |_| true).unwrap();
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_fs::init())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        let scope = app.fs_scope();
        assert!(!scope.is_allowed(folder.join("backup-1/data/clients.csv")));
        for f in read(&dir) {
            scope.allow_directory(&f, true).unwrap();
        }
        assert!(scope.is_allowed(folder.join("backup-1/data/clients.csv")));
        scope.allow_directory(&dir, true).unwrap();
        assert!(!scope.is_allowed(dir.join(FILE)));
        std::fs::remove_dir_all(&dir).unwrap();
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
