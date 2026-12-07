use std::io::{self, BufWriter, Write};

#[cfg(target_os = "macos")]
mod imp {
    use libc::{c_int, c_void, pid_t};
    use std::io::{self, Write};
    use std::mem::{size_of, zeroed};

    const PROC_PIDTBSDINFO: c_int = 3;
    const RUSAGE_INFO_V4: c_int = 4;

    #[repr(C)]
    struct ProcBsdInfo {
        pbi_flags: u32,
        pbi_status: u32,
        pbi_xstatus: u32,
        pbi_pid: u32,
        pbi_ppid: u32,
        pbi_uid: u32,
        pbi_gid: u32,
        pbi_ruid: u32,
        pbi_rgid: u32,
        pbi_svuid: u32,
        pbi_svgid: u32,
        rfu_1: u32,
        pbi_comm: [u8; 16],
        pbi_name: [u8; 32],
        pbi_nfiles: u32,
        pbi_pgid: u32,
        pbi_pjobc: u32,
        e_tdev: u32,
        e_tpgid: u32,
        pbi_nice: i32,
        pbi_start_tvsec: u64,
        pbi_start_tvusec: u64,
    }

    #[repr(C)]
    struct RusageInfoV4 {
        ri_uuid: [u8; 16],
        ri_user_time: u64,
        ri_system_time: u64,
        ri_pkg_idle_wkups: u64,
        ri_interrupt_wkups: u64,
        ri_pageins: u64,
        ri_wired_size: u64,
        ri_resident_size: u64,
        ri_phys_footprint: u64,
        ri_proc_start_abstime: u64,
        ri_proc_exit_abstime: u64,
        _rest: [u64; 24],
    }

    extern "C" {
        fn proc_listallpids(buffer: *mut c_void, buffersize: c_int) -> c_int;
        fn proc_pidinfo(
            pid: c_int,
            flavor: c_int,
            arg: u64,
            buffer: *mut c_void,
            buffersize: c_int,
        ) -> c_int;
        fn proc_pid_rusage(pid: c_int, flavor: c_int, buffer: *mut c_void) -> c_int;
    }

    fn list_pids() -> Vec<pid_t> {
        // SAFETY: querying count with null buffer is documented by libproc.
        let count = unsafe { proc_listallpids(std::ptr::null_mut(), 0) };
        let cap = if count > 0 { (count as usize) + 128 } else { 2048 };
        let mut pids = vec![0 as pid_t; cap];
        // SAFETY: buffer has `cap * size_of::<pid_t>()` writable bytes.
        let filled = unsafe {
            proc_listallpids(
                pids.as_mut_ptr().cast::<c_void>(),
                (pids.len() * size_of::<pid_t>()) as c_int,
            )
        };
        if filled <= 0 {
            return Vec::new();
        }
        pids.truncate((filled as usize).min(cap));
        pids
    }

    fn cstr_bytes(buf: &[u8]) -> &str {
        let end = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
        std::str::from_utf8(&buf[..end]).unwrap_or("")
    }

    pub fn write_darwin_footprints<W: Write>(out: &mut W) -> io::Result<()> {
        for pid in list_pids() {
            if pid <= 0 {
                continue;
            }
            // SAFETY: RusageInfoV4 is POD; zeroed memory is valid.
            let mut usage: RusageInfoV4 = unsafe { zeroed() };
            // SAFETY: usage points to a valid RusageInfoV4 struct.
            let rc = unsafe {
                proc_pid_rusage(pid, RUSAGE_INFO_V4, (&mut usage as *mut RusageInfoV4).cast())
            };
            if rc == 0 {
                writeln!(out, "{} {}", pid, usage.ri_phys_footprint)?;
            }
        }
        Ok(())
    }

    pub fn write_process_metrics<W: Write>(out: &mut W, with_names: bool) -> io::Result<()> {
        for pid in list_pids() {
            if pid <= 0 {
                continue;
            }
            // SAFETY: ProcBsdInfo is POD.
            let mut bsd: ProcBsdInfo = unsafe { zeroed() };
            // SAFETY: buffer size matches ProcBsdInfo.
            let got = unsafe {
                proc_pidinfo(
                    pid,
                    PROC_PIDTBSDINFO,
                    0,
                    (&mut bsd as *mut ProcBsdInfo).cast(),
                    size_of::<ProcBsdInfo>() as c_int,
                )
            };
            if got < size_of::<ProcBsdInfo>() as c_int {
                continue;
            }
            // SAFETY: RusageInfoV4 is POD.
            let mut usage: RusageInfoV4 = unsafe { zeroed() };
            let has_rusage = unsafe {
                proc_pid_rusage(pid, RUSAGE_INFO_V4, (&mut usage as *mut RusageInfoV4).cast())
            } == 0;
            let mem = if has_rusage && usage.ri_phys_footprint > 0 {
                usage.ri_phys_footprint
            } else if has_rusage {
                usage.ri_resident_size
            } else {
                0
            };
            let kernel_100ns = if has_rusage { usage.ri_system_time / 100 } else { 0 };
            let user_100ns = if has_rusage { usage.ri_user_time / 100 } else { 0 };
            let start_ticks = bsd
                .pbi_start_tvsec
                .saturating_mul(10_000_000)
                .saturating_add(bsd.pbi_start_tvusec.saturating_mul(10));
            let private_kb = mem / 1024;
            if with_names {
                let raw_name = cstr_bytes(&bsd.pbi_name);
                let name = if raw_name.is_empty() {
                    cstr_bytes(&bsd.pbi_comm)
                } else {
                    raw_name
                };
                writeln!(
                    out,
                    "{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
                    bsd.pbi_pid,
                    bsd.pbi_ppid,
                    mem,
                    kernel_100ns,
                    user_100ns,
                    start_ticks.max(1),
                    private_kb,
                    name
                )?;
            } else {
                writeln!(
                    out,
                    "{}\t{}\t{}\t{}\t{}\t{}\t{}",
                    bsd.pbi_pid,
                    bsd.pbi_ppid,
                    mem,
                    kernel_100ns,
                    user_100ns,
                    start_ticks.max(1),
                    private_kb
                )?;
            }
        }
        Ok(())
    }
}

#[cfg(windows)]
mod imp {
    use std::ffi::OsString;
    use std::io::{self, Write};
    use std::mem::{size_of, zeroed};
    use std::os::windows::ffi::OsStringExt;

    type Handle = *mut core::ffi::c_void;
    const INVALID_HANDLE_VALUE: Handle = (-1isize) as Handle;
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const DOTNET_FILETIME_OFFSET_TICKS: u64 = 504_911_232_000_000_000;

    #[repr(C)]
    #[derive(Copy, Clone)]
    struct FileTime {
        low: u32,
        high: u32,
    }

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    #[repr(C)]
    struct ProcessMemoryCountersEx {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
        private_usage: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> Handle;
        fn Process32FirstW(h_snapshot: Handle, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: Handle, lppe: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(desired_access: u32, inherit_handle: i32, process_id: u32) -> Handle;
        fn CloseHandle(h_object: Handle) -> i32;
        fn GetProcessTimes(
            h_process: Handle,
            creation: *mut FileTime,
            exit: *mut FileTime,
            kernel: *mut FileTime,
            user: *mut FileTime,
        ) -> i32;
        fn K32GetProcessMemoryInfo(
            process: Handle,
            ppsmem_counters: *mut ProcessMemoryCountersEx,
            cb: u32,
        ) -> i32;
    }

    fn ft_u64(ft: FileTime) -> u64 {
        ((ft.high as u64) << 32) | (ft.low as u64)
    }

    pub fn write_darwin_footprints<W: Write>(_out: &mut W) -> io::Result<()> {
        Ok(())
    }

    pub fn write_process_metrics<W: Write>(out: &mut W, with_names: bool) -> io::Result<()> {
        // SAFETY: Win32 snapshot creation takes no pointers.
        let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snap.is_null() || snap == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: ProcessEntry32W is POD; dw_size initialized before FirstW.
        let mut entry: ProcessEntry32W = unsafe { zeroed() };
        entry.dw_size = size_of::<ProcessEntry32W>() as u32;
        // SAFETY: snap is valid and entry.dw_size is set.
        let mut ok = unsafe { Process32FirstW(snap, &mut entry) };
        while ok != 0 {
            let pid = entry.th32_process_id;
            let ppid = entry.th32_parent_process_id;
            if pid > 0 {
                let mut working_set: u64 = 0;
                let mut private_kb: Option<u64> = None;
                let mut kernel_ticks: u64 = 0;
                let mut user_ticks: u64 = 0;
                let mut start_ticks: u64 = 0;
                // SAFETY: read-only limited process handle.
                let proc_handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
                if !proc_handle.is_null() {
                    // SAFETY: ProcessMemoryCountersEx is POD with cb set.
                    let mut mem: ProcessMemoryCountersEx = unsafe { zeroed() };
                    mem.cb = size_of::<ProcessMemoryCountersEx>() as u32;
                    // SAFETY: proc_handle and mem are valid.
                    if unsafe { K32GetProcessMemoryInfo(proc_handle, &mut mem, mem.cb) } != 0 {
                        working_set = mem.working_set_size as u64;
                        let committed = if mem.private_usage > 0 {
                            mem.private_usage
                        } else {
                            mem.pagefile_usage
                        };
                        private_kb = Some((committed as u64) / 1024);
                    }
                    let mut c = FileTime { low: 0, high: 0 };
                    let mut e = FileTime { low: 0, high: 0 };
                    let mut k = FileTime { low: 0, high: 0 };
                    let mut u = FileTime { low: 0, high: 0 };
                    // SAFETY: all four FileTime pointers are valid stack locals.
                    if unsafe { GetProcessTimes(proc_handle, &mut c, &mut e, &mut k, &mut u) } != 0
                    {
                        kernel_ticks = ft_u64(k);
                        user_ticks = ft_u64(u);
                        let raw_start = ft_u64(c);
                        if raw_start > 0 {
                            start_ticks = raw_start.saturating_add(DOTNET_FILETIME_OFFSET_TICKS);
                        }
                    }
                    // SAFETY: proc_handle is non-null from OpenProcess.
                    unsafe {
                        CloseHandle(proc_handle);
                    }
                }
                let priv_str = private_kb.map(|v| v.to_string()).unwrap_or_default();
                let start_str = if start_ticks > 0 {
                    start_ticks.to_string()
                } else {
                    String::new()
                };
                if with_names {
                    let nul = entry
                        .sz_exe_file
                        .iter()
                        .position(|&ch| ch == 0)
                        .unwrap_or(entry.sz_exe_file.len());
                    let exe = OsString::from_wide(&entry.sz_exe_file[..nul])
                        .to_string_lossy()
                        .into_owned();
                    writeln!(
                        out,
                        "{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
                        pid, ppid, working_set, kernel_ticks, user_ticks, start_str, priv_str, exe
                    )?;
                } else {
                    writeln!(
                        out,
                        "{}\t{}\t{}\t{}\t{}\t{}\t{}",
                        pid, ppid, working_set, kernel_ticks, user_ticks, start_str, priv_str
                    )?;
                }
            }
            // SAFETY: snap and entry remain valid.
            ok = unsafe { Process32NextW(snap, &mut entry) };
        }
        // SAFETY: snap was validated above.
        unsafe {
            CloseHandle(snap);
        }
        Ok(())
    }
}

#[cfg(target_os = "linux")]
mod imp {
    use std::fs;
    use std::io::{self, Write};

    pub fn write_darwin_footprints<W: Write>(_out: &mut W) -> io::Result<()> {
        Ok(())
    }

    pub fn write_process_metrics<W: Write>(out: &mut W, with_names: bool) -> io::Result<()> {
        let page_size = unsafe { libc::sysconf(libc::_SC_PAGESIZE) }.max(4096) as u64;
        let clk_tck = unsafe { libc::sysconf(libc::_SC_CLK_TCK) }.max(100) as u64;
        let ticks_to_100ns = 10_000_000 / clk_tck.max(1);
        let Ok(entries) = fs::read_dir("/proc") else {
            return Ok(());
        };
        for entry in entries.flatten() {
            let file_name = entry.file_name();
            let Some(pid_str) = file_name.to_str() else {
                continue;
            };
            let Ok(pid) = pid_str.parse::<u32>() else {
                continue;
            };
            let Ok(stat) = fs::read_to_string(format!("/proc/{pid}/stat")) else {
                continue;
            };
            let Some(open_paren) = stat.find('(') else {
                continue;
            };
            let Some(close_paren) = stat.rfind(')') else {
                continue;
            };
            let comm = &stat[open_paren + 1..close_paren];
            let after: Vec<&str> = stat[close_paren + 1..].split_whitespace().collect();
            if after.len() < 22 {
                continue;
            }
            let ppid = after[1].parse::<u32>().unwrap_or(0);
            let utime = after[11].parse::<u64>().unwrap_or(0) * ticks_to_100ns;
            let stime = after[12].parse::<u64>().unwrap_or(0) * ticks_to_100ns;
            let start = after[19].parse::<u64>().unwrap_or(1).max(1) * ticks_to_100ns;
            let rss_pages = after[21].parse::<u64>().unwrap_or(0);
            let rss_bytes = rss_pages * page_size;
            if with_names {
                writeln!(
                    out,
                    "{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
                    pid,
                    ppid,
                    rss_bytes,
                    stime,
                    utime,
                    start,
                    rss_bytes / 1024,
                    comm
                )?;
            } else {
                writeln!(
                    out,
                    "{}\t{}\t{}\t{}\t{}\t{}\t{}",
                    pid,
                    ppid,
                    rss_bytes,
                    stime,
                    utime,
                    start,
                    rss_bytes / 1024
                )?;
            }
        }
        Ok(())
    }
}

pub fn run_process_metrics(with_names: bool) -> i32 {
    let stdout = io::stdout();
    let mut out = BufWriter::with_capacity(64 * 1024, stdout.lock());
    if imp::write_process_metrics(&mut out, with_names).is_err() || out.flush().is_err() {
        return 1;
    }
    0
}

pub fn run_darwin_footprints() -> i32 {
    let stdout = io::stdout();
    let mut out = BufWriter::with_capacity(32 * 1024, stdout.lock());
    if imp::write_darwin_footprints(&mut out).is_err() || out.flush().is_err() {
        return 1;
    }
    0
}
