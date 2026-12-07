#[cfg(windows)]
use std::env;

fn main() {
    println!("cargo:rerun-if-changed=app.manifest");
    println!("cargo:rerun-if-env-changed=ORCA_RUST_ENGINE_VERSION");

    #[cfg(windows)]
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let version = env::var("ORCA_RUST_ENGINE_VERSION").unwrap_or_else(|_| "1.0.0".to_string());
        let (major, minor, patch) = numeric_version_parts(&version);
        let mut resource = winresource::WindowsResource::new();
        resource.set("ProductName", "Orca");
        resource.set("FileDescription", "Orca Rust Engine");
        resource.set("CompanyName", "Stably AI");
        resource.set("InternalName", "orca-rust-engine.exe");
        resource.set("OriginalFilename", "orca-rust-engine.exe");
        resource.set("FileVersion", &format!("{major}.{minor}.{patch}.0"));
        resource.set("ProductVersion", &version);
        resource.set_version_info(
            winresource::VersionInfo::FILEVERSION,
            (major << 48) | (minor << 32) | (patch << 16),
        );
        resource.set_version_info(
            winresource::VersionInfo::PRODUCTVERSION,
            (major << 48) | (minor << 32) | (patch << 16),
        );
        resource.set_manifest_file("app.manifest");
        resource.compile().expect("failed to compile Windows resources");
    }
}

#[cfg(windows)]
fn numeric_version_parts(version: &str) -> (u64, u64, u64) {
    let base = version.split(['-', '+']).next().unwrap_or_default();
    let mut parts = base.split('.').map(|part| part.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}
