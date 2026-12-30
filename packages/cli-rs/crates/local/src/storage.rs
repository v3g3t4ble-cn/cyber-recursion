//! Atomic updates for model preferences and pinned sessions.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use opencode_util::busy;
use serde_json::Value;

use crate::jsonc;

/// `writeJsonAtomic`: compact `JSON.stringify` to `<file>.<pid>.<uuid>.tmp`, synced, then a rename, tried again while
/// Windows reports the file busy. The temporary file is removed when either step fails.
pub fn write_json_atomic(file: &Path, value: &Value) -> io::Result<()> {
    write_text_atomic(file, &jsonc::stringify(value))
}

/// [`write_json_atomic`] for any text.
pub fn write_text_atomic(file: &Path, text: &str) -> io::Result<()> {
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    let temp = PathBuf::from(format!("{}.{}.{}.tmp", file.display(), std::process::id(), crate::id::v4()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    busy::replace(file, &temp, &options, text.as_bytes())
}
