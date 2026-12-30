fn main() {
    println!("cargo::rerun-if-changed=build.rs");
    // `upgrade` downloads the release archive of the target it was built for.
    println!("cargo::rustc-env=OPENCODE_NATIVE_TARGET={}", std::env::var("TARGET").expect("Cargo sets TARGET"));
}
