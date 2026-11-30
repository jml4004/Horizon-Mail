fn main() {
    println!("cargo:rerun-if-env-changed=HORIZON_MICROSOFT_CLIENT_ID");
    println!("cargo:rerun-if-env-changed=HORIZON_MICROSOFT_TENANT_ID");
    println!("cargo:rerun-if-env-changed=HORIZON_GOOGLE_CLIENT_ID");
    println!("cargo:rerun-if-env-changed=HORIZON_GOOGLE_CLIENT_SECRET");
    tauri_build::build()
}
