# cli-rs

The root AGENTS.md applies. This workspace provides the native CLI and reusable Rust libraries.

- Use cargo directly from packages/cli-rs. The toolchain is pinned in rust-toolchain.toml.
- Declare third-party crates once in [workspace.dependencies].
- Never edit generated files manually. Run bun run generate for the Rust generators or follow the repository instructions for API changes.
- Use cargo test --locked --workspace for Rust tests. The TypeScript interop tests use an opencode executable on PATH when available.
