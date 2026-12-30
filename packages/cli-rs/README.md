# OpenCode native CLI

This Cargo workspace contains the native command-line client, API client and types, ACP bridge, local state, service and shared utilities. The default command and `serve` pass the original arguments to the TypeScript CLI, which serves the Web app. Set `OPENCODE_TS_BIN` if the TypeScript executable is outside `PATH`.

Run these commands from `packages/cli-rs` with the pinned Rust toolchain.

```sh
cargo run --locked --bin opencode-native -- --help
cargo test --locked --workspace
```

Run `bun run generate` to regenerate the Rust sources and CLI fixtures. For protocol and HTTP API changes, use `bun run generate` from `packages/client` with `rustfmt` available.
