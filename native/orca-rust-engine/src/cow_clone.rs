use std::path::Path;

pub const EXIT_TARGET_EXISTS: i32 = 17;
pub const EXIT_COW_UNSUPPORTED: i32 = 45;

#[cfg(target_os = "macos")]
pub fn run_cow_clone(source: &Path, target: &Path) -> i32 {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;

    extern "C" {
        fn clonefile(src: *const libc::c_char, dst: *const libc::c_char, flags: u32) -> libc::c_int;
    }

    let Ok(c_src) = CString::new(source.as_os_str().as_bytes()) else {
        return 1;
    };
    let Ok(c_dst) = CString::new(target.as_os_str().as_bytes()) else {
        return 1;
    };
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() && std::fs::create_dir_all(parent).is_err() {
            return 1;
        }
    }
    // SAFETY: c_src and c_dst are NUL-terminated valid paths; flags=0 follows symlinks at root? No:
    // CLONE_NOFOLLOW (0x0001) clones symlink itself if needed, whereas callers pass dereferenced copySource.
    let rc = unsafe { clonefile(c_src.as_ptr(), c_dst.as_ptr(), 0) };
    if rc == 0 {
        return 0;
    }
    match std::io::Error::last_os_error().raw_os_error().unwrap_or(1) {
        libc::EEXIST => EXIT_TARGET_EXISTS,
        libc::ENOTSUP | libc::EXDEV | libc::ENOSYS | libc::EINVAL => EXIT_COW_UNSUPPORTED,
        _ => 1,
    }
}

#[cfg(target_os = "linux")]
pub fn run_cow_clone(source: &Path, target: &Path) -> i32 {
    use std::fs::{self, File, OpenOptions};
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::io::AsRawFd;

    const FICLONE_IOCTL: libc::c_ulong = 0x4004_9409;

    fn clone_one_file(src: &Path, dst: &Path) -> Result<(), i32> {
        let src_file = File::open(src).map_err(|_| 1)?;
        let src_meta = src_file.metadata().map_err(|_| 1)?;
        let dst_file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(dst)
            .map_err(|err| {
                if err.kind() == std::io::ErrorKind::AlreadyExists {
                    EXIT_TARGET_EXISTS
                } else {
                    1
                }
            })?;
        // SAFETY: FICLONE takes source fd by value on Linux Btrfs/XFS/bcachefs.
        let rc = unsafe { libc::ioctl(dst_file.as_raw_fd(), FICLONE_IOCTL, src_file.as_raw_fd()) };
        if rc != 0 {
            let errno = std::io::Error::last_os_error().raw_os_error().unwrap_or(1);
            drop(dst_file);
            let _ = fs::remove_file(dst);
            return Err(match errno {
                libc::EOPNOTSUPP | libc::EXDEV | libc::ENOSYS | libc::EINVAL => EXIT_COW_UNSUPPORTED,
                _ => 1,
            });
        }
        let _ = dst_file.set_permissions(fs::Permissions::from_mode(src_meta.permissions().mode()));
        Ok(())
    }

    fn clone_tree(src: &Path, dst: &Path) -> Result<(), i32> {
        let meta = fs::symlink_metadata(src).map_err(|_| 1)?;
        if meta.file_type().is_symlink() {
            let link_target = fs::read_link(src).map_err(|_| 1)?;
            std::os::unix::fs::symlink(link_target, dst).map_err(|err| {
                if err.kind() == std::io::ErrorKind::AlreadyExists {
                    EXIT_TARGET_EXISTS
                } else {
                    1
                }
            })?;
            return Ok(());
        }
        if meta.is_file() {
            return clone_one_file(src, dst);
        }
        if meta.is_dir() {
            fs::create_dir(dst).map_err(|err| {
                if err.kind() == std::io::ErrorKind::AlreadyExists {
                    EXIT_TARGET_EXISTS
                } else {
                    1
                }
            })?;
            for entry in fs::read_dir(src).map_err(|_| 1)? {
                let entry = entry.map_err(|_| 1)?;
                let child_dst = dst.join(entry.file_name());
                if let Err(code) = clone_tree(&entry.path(), &child_dst) {
                    if code == EXIT_COW_UNSUPPORTED {
                        let _ = fs::remove_dir_all(dst);
                    }
                    return Err(code);
                }
            }
            let _ = fs::set_permissions(dst, fs::Permissions::from_mode(meta.permissions().mode()));
        }
        Ok(())
    }

    if target.symlink_metadata().is_ok() {
        return EXIT_TARGET_EXISTS;
    }
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() && std::fs::create_dir_all(parent).is_err() {
            return 1;
        }
    }
    match clone_tree(source, target) {
        Ok(()) => 0,
        Err(code) => code,
    }
}

#[cfg(windows)]
pub fn run_cow_clone(_source: &Path, target: &Path) -> i32 {
    if target.symlink_metadata().is_ok() {
        return EXIT_TARGET_EXISTS;
    }
    EXIT_COW_UNSUPPORTED
}
