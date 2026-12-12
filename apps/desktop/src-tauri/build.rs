fn copy_tree(from: &std::path::Path, to: &std::path::Path) {
    std::fs::create_dir_all(to).expect("create sqlcipher source copy directory");
    for entry in std::fs::read_dir(from).expect("read sqlcipher-src source directory") {
        let entry = entry.expect("read sqlcipher-src directory entry");
        let target = to.join(entry.file_name());
        if entry.file_type().expect("stat sqlcipher-src entry").is_dir() {
            copy_tree(&entry.path(), &target);
        } else {
            std::fs::copy(entry.path(), &target).expect("copy sqlcipher-src file");
        }
    }
}

fn build_sqlcipher_libtomcrypt() {
    let out_dir = std::path::PathBuf::from(std::env::var_os("OUT_DIR").expect("OUT_DIR"));
    let dir = out_dir.join("sqlcipher_src");
    copy_tree(sqlcipher_src::source_dir(), &dir);
    let include = dir.join(sqlcipher_src::LIBTOMCRYPT_INCLUDE_DIR);

    let mut ltc = cc::Build::new();
    ltc.include(&include)
        .define("LTC_SOURCE", None)
        .warnings(false)
        .cargo_metadata(false);
    for source in sqlcipher_src::LIBTOMCRYPT_SOURCES {
        ltc.file(dir.join(source));
    }
    let ltc_objects = ltc.compile_intermediates();

    let mut sqlcipher = cc::Build::new();
    sqlcipher
        .file(dir.join(sqlcipher_src::SOURCE_FILE))
        .include(&dir)
        .include(&include)
        .define("SQLITE_CORE", None)
        .define("SQLITE_THREADSAFE", "1")
        .define("SQLITE_DEFAULT_FOREIGN_KEYS", "1")
        .define("SQLITE_ENABLE_FTS5", None)
        .define("SQLITE_ENABLE_JSON1", None)
        .define("SQLITE_USE_URI", None)
        .define("SQLITE_HAS_CODEC", None)
        .define("SQLCIPHER_CRYPTO_LIBTOMCRYPT", None)
        .define("SQLITE_TEMP_STORE", "2")
        .define("SQLITE_EXTRA_INIT", "sqlcipher_extra_init")
        .define("SQLITE_EXTRA_SHUTDOWN", "sqlcipher_extra_shutdown")
        .define("HAVE_STDINT_H", "1")
        .objects(ltc_objects)
        .warnings(false)
        .cargo_metadata(false);
    sqlcipher.compile("sqlcipher");

    println!("cargo:rustc-link-search=native={}", out_dir.display());
    if std::env::var("CARGO_CFG_TARGET_OS").is_ok_and(|os| os == "windows") {
        println!("cargo:rustc-link-lib=advapi32");
        println!("cargo:rustc-link-lib=crypt32");
        println!("cargo:rustc-link-lib=bcrypt");
        println!("cargo:rustc-link-lib=winhttp");
        println!("cargo:rustc-link-lib=shell32");
    }
}

fn main() {
    build_sqlcipher_libtomcrypt();
    tauri_build::build()
}
