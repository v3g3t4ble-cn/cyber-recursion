//! What the oracle-driven tests share: the TypeScript checkout and the `bun` command that runs an oracle in it.

use std::path::{Path, PathBuf};

pub fn ts_root() -> PathBuf {
    // Strip Windows' verbatim prefix (`\\?\`), which Bun's ESM loader rejects on `import()`.
    let root = std::env::var_os("OPENCODE_TS_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../.."));
    opencode_util::path::realpath(&root).unwrap_or(root)
}
