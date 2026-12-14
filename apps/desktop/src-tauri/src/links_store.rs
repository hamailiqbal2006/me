use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::learn_store::LearningStore;

const MAX_CATEGORY_NAME_LEN: usize = 48;
const MAX_LINK_NAME_LEN: usize = 80;
const MAX_URL_LEN: usize = 2048;
const MAX_HTML_BYTES: usize = 512 * 1024;
const MAX_MANIFEST_BYTES: usize = 256 * 1024;
const MAX_ICON_BYTES: usize = 1024 * 1024;
const MAX_REDIRECT_HOPS: usize = 4;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkCategoryDto {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub sort_order: i64,
    pub link_count: i64,
    pub created_at_utc: String,
    pub updated_at_utc: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedLinkDto {
    pub id: String,
    pub category_id: String,
    pub name: String,
    pub url: String,
    pub domain: String,
    pub sort_order: i64,
    pub icon_path: Option<String>,
    pub icon_mime: Option<String>,
    pub icon_status: String,
    pub icon_data_url: Option<String>,
    pub created_at_utc: String,
    pub updated_at_utc: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinksWorkspaceDto {
    pub categories: Vec<LinkCategoryDto>,
    pub links: Vec<SavedLinkDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateLinkCategoryInput {
    pub name: String,
    pub now_utc: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameLinkCategoryInput {
    pub category_id: String,
    pub name: String,
    pub now_utc: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteLinkCategoryInput {
    pub category_id: String,
    pub move_links_to_category_id: Option<String>,
    pub now_utc: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddSavedLinkInput {
    pub category_id: String,
    pub name: String,
    pub url: String,
    pub now_utc: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSavedLinkInput {
    pub link_id: String,
    pub category_id: String,
    pub name: String,
    pub url: String,
    pub now_utc: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderSavedLinksInput {
    pub category_id: String,
    pub ordered_link_ids: Vec<String>,
    pub now_utc: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedHttpUrl {
    pub scheme: String,
    pub host: String,
    pub port: u16,
    pub path_and_query: String,
    pub canonical_url: String,
    pub normalized_url: String,
    pub display_domain: String,
    pub origin: String,
}

fn now_utc_iso(override_utc: Option<&str>) -> String {
    if let Some(val) = override_utc {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("unix-{secs}")
}

fn generate_id(prefix: &str, seed_text: &str) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut hash: u64 = 0xcbf29ce484222325 ^ (nanos as u64);
    for b in seed_text.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{prefix}_{:016x}", hash)
}

fn fnv1a_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in input.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:016x}", hash)
}

fn sanitize_domain_prefix(domain: &str) -> String {
    let clean: String = domain
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .take(32)
        .collect();
    if clean.is_empty() {
        "site".to_string()
    } else {
        clean
    }
}

fn normalize_category_name(name: &str) -> Result<(String, String), String> {
    let cleaned = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.is_empty() {
        return Err("Category name cannot be empty.".to_string());
    }
    if cleaned.chars().count() > MAX_CATEGORY_NAME_LEN {
        return Err(format!(
            "Category name must be at most {MAX_CATEGORY_NAME_LEN} characters."
        ));
    }
    Ok((cleaned.clone(), cleaned.to_ascii_lowercase()))
}

fn normalize_link_name(name: &str) -> Result<String, String> {
    let cleaned = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.is_empty() {
        return Err("Website name cannot be empty.".to_string());
    }
    if cleaned.chars().count() > MAX_LINK_NAME_LEN {
        return Err(format!(
            "Website name must be at most {MAX_LINK_NAME_LEN} characters."
        ));
    }
    Ok(cleaned)
}

pub fn parse_and_validate_http_url(raw: &str) -> Result<ParsedHttpUrl, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Website URL cannot be empty.".to_string());
    }
    if trimmed.len() > MAX_URL_LEN {
        return Err("Website URL is too long.".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("Website URL contains invalid whitespace or control characters.".to_string());
    }

    let (scheme, after_scheme) = if let Some(rest) = trimmed.strip_prefix("https://") {
        ("https".to_string(), rest)
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        ("http".to_string(), rest)
    } else if let Some((prefix, rest)) = trimmed.split_once("://") {
        if prefix.eq_ignore_ascii_case("https") {
            ("https".to_string(), rest)
        } else if prefix.eq_ignore_ascii_case("http") {
            ("http".to_string(), rest)
        } else {
            return Err("Only http:// and https:// website URLs are supported.".to_string());
        }
    } else {
        return Err("Enter a complete website URL starting with https:// or http://.".to_string());
    };

    if after_scheme.is_empty() {
        return Err("Website URL is missing a domain name.".to_string());
    }

    // Strip fragment first cleanly
    let without_fragment = after_scheme.split('#').next().unwrap_or(after_scheme);
    let authority_end = without_fragment
        .find(|c| c == '/' || c == '?')
        .unwrap_or(without_fragment.len());
    let authority = &without_fragment[..authority_end];
    let tail = &without_fragment[authority_end..];

    if authority.is_empty() {
        return Err("Website URL is missing a domain name.".to_string());
    }
    if authority.contains('@') {
        return Err("URLs containing embedded usernames or passwords are not permitted.".to_string());
    }

    let (host_raw, port_opt): (&str, Option<u16>) = if authority.starts_with('[') {
        let close = authority
            .find(']')
            .ok_or_else(|| "Malformed IPv6 host in URL.".to_string())?;
        let inside = &authority[1..close];
        let rem = &authority[close + 1..];
        let p = if rem.is_empty() {
            None
        } else if let Some(port_str) = rem.strip_prefix(':') {
            let parsed = port_str
                .parse::<u16>()
                .map_err(|_| "Invalid port number in URL.".to_string())?;
            if parsed == 0 {
                return Err("Invalid port number in URL.".to_string());
            }
            Some(parsed)
        } else {
            return Err("Malformed host and port syntax in URL.".to_string());
        };
        (inside, p)
    } else if let Some((h, port_str)) = authority.rsplit_once(':') {
        if port_str.is_empty() || !port_str.chars().all(|c| c.is_ascii_digit()) {
            return Err("Invalid port number in URL.".to_string());
        }
        let parsed = port_str
            .parse::<u16>()
            .map_err(|_| "Invalid port number in URL.".to_string())?;
        if parsed == 0 {
            return Err("Invalid port number in URL.".to_string());
        }
        (h, Some(parsed))
    } else {
        (authority, None)
    };

    let host = host_raw.trim_end_matches('.').to_ascii_lowercase();
    if host.is_empty() || host.len() > 253 {
        return Err("Invalid domain name in URL.".to_string());
    }

    let is_ipv6_lit = host.parse::<Ipv6Addr>().is_ok();
    let is_ipv4_lit = host.parse::<Ipv4Addr>().is_ok();
    if !is_ipv6_lit && !is_ipv4_lit {
        if host.starts_with('-')
            || host.ends_with('-')
            || host.contains("..")
            || !host.contains('.')
        {
            return Err("Enter a valid public website domain (for example, https://github.com).".to_string());
        }
        for label in host.split('.') {
            if label.is_empty()
                || label.len() > 63
                || label.starts_with('-')
                || label.ends_with('-')
                || !label
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-')
            {
                return Err("Website domain contains invalid characters.".to_string());
            }
        }
        let tld = host.rsplit('.').next().unwrap_or("");
        if tld.len() < 2 || tld.chars().all(|c| c.is_ascii_digit()) {
            return Err("Enter a valid website domain extension.".to_string());
        }
    }

    if is_forbidden_hostname(&host) {
        return Err("Localhost and internal network hosts are not allowed.".to_string());
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        if is_forbidden_ip(ip) {
            return Err("Private and loopback IP addresses are not allowed.".to_string());
        }
    }

    let default_port = if scheme == "https" { 443 } else { 80 };
    let port = port_opt.unwrap_or(default_port);

    let host_authority = if is_ipv6_lit {
        format!("[{host}]")
    } else {
        host.clone()
    };
    let port_suffix = if port == default_port {
        String::new()
    } else {
        format!(":{port}")
    };
    let origin = format!("{scheme}://{host_authority}{port_suffix}");

    let (path_part, query_part) = match tail.split_once('?') {
        Some((p, q)) => (p, Some(q)),
        None => (tail, None),
    };
    let clean_path = if path_part.is_empty() || path_part == "/" {
        String::new()
    } else {
        path_part.to_string()
    };
    let path_and_query = match query_part {
        Some(q) => {
            let p = if clean_path.is_empty() { "/" } else { &clean_path };
            format!("{p}?{q}")
        }
        None => {
            if clean_path.is_empty() {
                "/".to_string()
            } else {
                clean_path.clone()
            }
        }
    };

    let canonical_tail = match query_part {
        Some(q) => format!(
            "{}?{}",
            if clean_path.is_empty() { "" } else { &clean_path },
            q
        ),
        None => clean_path.clone(),
    };
    let canonical_url = format!("{origin}{canonical_tail}");
    let norm_host = host.strip_prefix("www.").unwrap_or(&host).to_string();
    let norm_authority = if is_ipv6_lit {
        format!("[{host}]")
    } else {
        norm_host.clone()
    };
    let normalized_url = format!(
        "{scheme}://{norm_authority}{port_suffix}{}",
        canonical_tail.trim_end_matches('/')
    );

    Ok(ParsedHttpUrl {
        scheme,
        host,
        port,
        path_and_query,
        canonical_url,
        normalized_url,
        display_domain: norm_host,
        origin,
    })
}

pub fn is_forbidden_hostname(host: &str) -> bool {
    let lower = host.trim_end_matches('.').to_ascii_lowercase();
    lower == "localhost"
        || lower.ends_with(".localhost")
        || lower.ends_with(".local")
        || lower.ends_with(".internal")
        || lower.ends_with(".home.arpa")
        || lower.ends_with(".localdomain")
        || lower == "ip6-localhost"
        || lower == "ip6-loopback"
}

pub fn is_forbidden_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_forbidden_ipv4(v4),
        IpAddr::V6(v6) => is_forbidden_ipv6(v6),
    }
}

fn is_forbidden_ipv4(v4: Ipv4Addr) -> bool {
    let [a, b, c, _d] = v4.octets();
    v4.is_loopback()
        || v4.is_private()
        || v4.is_link_local()
        || v4.is_unspecified()
        || v4.is_broadcast()
        || v4.is_multicast()
        || a == 0 // "this" network 0.0.0.0/8
        || (a == 100 && (b & 0xc0) == 64) // CGNAT 100.64.0.0/10
        || (a == 192 && b == 0 && c == 0) // IETF protocol assignments
        || (a == 192 && b == 0 && c == 2) // TEST-NET-1
        || (a == 192 && b == 88 && c == 99) // 6to4 relay anycast
        || (a == 198 && (b == 18 || b == 19)) // benchmarking 198.18.0.0/15
        || (a == 198 && b == 51 && c == 100) // TEST-NET-2
        || (a == 203 && b == 0 && c == 113) // TEST-NET-3
        || a >= 240 // reserved future/broadcast
}

fn is_forbidden_ipv6(v6: Ipv6Addr) -> bool {
    if let Some(mapped) = v6.to_ipv4_mapped() {
        return is_forbidden_ipv4(mapped);
    }
    let segs = v6.segments();
    v6.is_loopback()
        || v6.is_unspecified()
        || v6.is_multicast()
        || (segs[0] & 0xfe00) == 0xfc00 // unique-local fc00::/7
        || (segs[0] & 0xffc0) == 0xfe80 // unicast link-local fe80::/10
        || (segs[0] & 0xffc0) == 0xfec0 // deprecated site-local fec0::/10
        || (segs[0] == 0x2001 && segs[1] == 0x0db8) // documentation 2001:db8::/32
        || (segs[0] == 0x0100 && segs[1] == 0 && segs[2] == 0 && segs[3] == 0) // discard-only 100::/64
}

pub fn validate_public_host_ssrf(parsed: &ParsedHttpUrl) -> Result<(), String> {
    if is_forbidden_hostname(&parsed.host) {
        return Err("Blocked internal or localhost hostname.".to_string());
    }
    if let Ok(ip) = parsed.host.parse::<IpAddr>() {
        if is_forbidden_ip(ip) {
            return Err("Blocked private or loopback IP address.".to_string());
        }
        return Ok(());
    }
    let addrs: Vec<_> = (parsed.host.as_str(), parsed.port)
        .to_socket_addrs()
        .map_err(|e| format!("Could not resolve domain '{}': {e}", parsed.display_domain))?
        .collect();
    if addrs.is_empty() {
        return Err(format!("No IP addresses resolved for '{}'.", parsed.display_domain));
    }
    for addr in addrs {
        if is_forbidden_ip(addr.ip()) {
            return Err("Resolved address points to a private or loopback network (blocked).".to_string());
        }
    }
    Ok(())
}

#[cfg(windows)]
mod win_http_links {
    use super::*;
    use std::ffi::c_void;
    use std::ptr;

    type HINTERNET = *mut c_void;
    const WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY: u32 = 4;
    const WINHTTP_FLAG_SECURE: u32 = 0x0080_0000;
    const WINHTTP_QUERY_STATUS_CODE: u32 = 19;
    const WINHTTP_QUERY_LOCATION: u32 = 33;
    const WINHTTP_QUERY_CONTENT_TYPE: u32 = 1;
    const WINHTTP_QUERY_FLAG_NUMBER: u32 = 0x2000_0000;
    const WINHTTP_OPTION_REDIRECT_POLICY: u32 = 88;
    const WINHTTP_OPTION_REDIRECT_POLICY_NEVER: u32 = 0;

    #[link(name = "winhttp")]
    extern "system" {
        fn WinHttpOpen(
            pszAgentW: *const u16,
            dwAccessType: u32,
            pszProxyW: *const u16,
            pszProxyBypassW: *const u16,
            dwFlags: u32,
        ) -> HINTERNET;
        fn WinHttpSetTimeouts(
            hSession: HINTERNET,
            resolve: i32,
            connect: i32,
            send: i32,
            receive: i32,
        ) -> i32;
        fn WinHttpSetOption(
            hInternet: HINTERNET,
            option: u32,
            buffer: *mut c_void,
            length: u32,
        ) -> i32;
        fn WinHttpConnect(
            hSession: HINTERNET,
            pswzServerName: *const u16,
            nServerPort: u16,
            dwReserved: u32,
        ) -> HINTERNET;
        fn WinHttpOpenRequest(
            hConnect: HINTERNET,
            pwszVerb: *const u16,
            pwszObjectName: *const u16,
            pwszVersion: *const u16,
            pwszReferrer: *const u16,
            ppwszAcceptTypes: *const *const u16,
            dwFlags: u32,
        ) -> HINTERNET;
        fn WinHttpAddRequestHeaders(
            hRequest: HINTERNET,
            lpszHeaders: *const u16,
            dwHeadersLength: u32,
            dwModifiers: u32,
        ) -> i32;
        fn WinHttpSendRequest(
            hRequest: HINTERNET,
            lpszHeaders: *const u16,
            dwHeadersLength: u32,
            lpOptional: *mut c_void,
            dwOptionalLength: u32,
            dwTotalLength: u32,
            dwContext: usize,
        ) -> i32;
        fn WinHttpReceiveResponse(hRequest: HINTERNET, lpReserved: *mut c_void) -> i32;
        fn WinHttpQueryHeaders(
            hRequest: HINTERNET,
            dwInfoLevel: u32,
            pwszName: *const u16,
            lpBuffer: *mut c_void,
            lpdwBufferLength: *mut u32,
            lpdwIndex: *mut u32,
        ) -> i32;
        fn WinHttpQueryDataAvailable(hRequest: HINTERNET, lpdwNumberOfBytesAvailable: *mut u32)
            -> i32;
        fn WinHttpReadData(
            hRequest: HINTERNET,
            lpBuffer: *mut c_void,
            dwNumberOfBytesToRead: u32,
            lpdwNumberOfBytesRead: *mut u32,
        ) -> i32;
        fn WinHttpCloseHandle(hInternet: HINTERNET) -> i32;
    }

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut c_void,
            lpOperation: *const u16,
            lpFile: *const u16,
            lpParameters: *const u16,
            lpDirectory: *const u16,
            nShowCmd: i32,
        ) -> isize;
    }

    struct HandleGuard(HINTERNET);
    impl Drop for HandleGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    WinHttpCloseHandle(self.0);
                }
            }
        }
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn query_header_string(request: HINTERNET, info_level: u32) -> Option<String> {
        let mut len: u32 = 0;
        unsafe {
            WinHttpQueryHeaders(
                request,
                info_level,
                ptr::null(),
                ptr::null_mut(),
                &mut len,
                ptr::null_mut(),
            );
        }
        if len == 0 || len > 16384 {
            return None;
        }
        let mut buf = vec![0u16; (len as usize / 2) + 2];
        let ok = unsafe {
            WinHttpQueryHeaders(
                request,
                info_level,
                ptr::null(),
                buf.as_mut_ptr().cast::<c_void>(),
                &mut len,
                ptr::null_mut(),
            )
        };
        if ok == 0 {
            return None;
        }
        let char_len = (len as usize) / 2;
        let slice = &buf[..char_len.min(buf.len())];
        let trimmed = String::from_utf16_lossy(slice)
            .trim_end_matches('\0')
            .trim()
            .to_string();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        }
    }

    pub struct FetchedResource {
        pub final_url: ParsedHttpUrl,
        pub status_code: u32,
        pub content_type: Option<String>,
        pub bytes: Vec<u8>,
    }

    fn fetch_single_hop(
        parsed: &ParsedHttpUrl,
        accept_header: &str,
        max_bytes: usize,
        stop_at_head_close: bool,
    ) -> Result<(u32, Option<String>, Option<String>, Vec<u8>), String> {
        validate_public_host_ssrf(parsed)?;

        let agent_w = wide("Mozilla/5.0 (Windows NT 10.0; Win64; x64) ME-Desktop/0.4");
        let host_w = wide(&parsed.host);
        let verb_w = wide("GET");
        let path_w = wide(&parsed.path_and_query);
        let headers_w = wide(accept_header);

        let session = HandleGuard(unsafe {
            WinHttpOpen(
                agent_w.as_ptr(),
                WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                ptr::null(),
                ptr::null(),
                0,
            )
        });
        if session.0.is_null() {
            return Err("WinHttpOpen failed initializing metadata session.".to_string());
        }
        unsafe {
            WinHttpSetTimeouts(session.0, 4000, 4000, 4000, 5000);
        }

        let connect = HandleGuard(unsafe {
            WinHttpConnect(session.0, host_w.as_ptr(), parsed.port, 0)
        });
        if connect.0.is_null() {
            return Err("WinHttpConnect failed connecting to site.".to_string());
        }

        let flags = if parsed.scheme == "https" {
            WINHTTP_FLAG_SECURE
        } else {
            0
        };
        let request = HandleGuard(unsafe {
            WinHttpOpenRequest(
                connect.0,
                verb_w.as_ptr(),
                path_w.as_ptr(),
                ptr::null(),
                ptr::null(),
                ptr::null(),
                flags,
            )
        });
        if request.0.is_null() {
            return Err("WinHttpOpenRequest failed.".to_string());
        }

        // Disable automatic redirects so every redirect hop is explicitly SSRF-checked
        let mut policy: u32 = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
        if unsafe {
            WinHttpSetOption(
                request.0,
                WINHTTP_OPTION_REDIRECT_POLICY,
                (&mut policy as *mut u32).cast::<c_void>(),
                4,
            )
        } == 0
        {
            return Err("Failed configuring strict redirect policy.".to_string());
        }

        unsafe {
            WinHttpAddRequestHeaders(
                request.0,
                headers_w.as_ptr(),
                u32::MAX,
                0x2000_0000, // WINHTTP_ADDREQ_FLAG_ADD
            );
        }

        if unsafe { WinHttpSendRequest(request.0, ptr::null(), 0, ptr::null_mut(), 0, 0, 0) } == 0 {
            return Err("Network request failed (offline or TLS connection refused).".to_string());
        }
        if unsafe { WinHttpReceiveResponse(request.0, ptr::null_mut()) } == 0 {
            return Err("No HTTP response received from remote website.".to_string());
        }

        let mut status_code: u32 = 0;
        let mut status_size: u32 = std::mem::size_of::<u32>() as u32;
        unsafe {
            WinHttpQueryHeaders(
                request.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                ptr::null(),
                (&mut status_code as *mut u32).cast::<c_void>(),
                &mut status_size,
                ptr::null_mut(),
            );
        }
        let location = query_header_string(request.0, WINHTTP_QUERY_LOCATION);
        let content_type = query_header_string(request.0, WINHTTP_QUERY_CONTENT_TYPE);

        if matches!(status_code, 301 | 302 | 303 | 307 | 308) {
            return Ok((status_code, location, content_type, Vec::new()));
        }

        let mut body = Vec::<u8>::new();
        let started = std::time::Instant::now();
        loop {
            if started.elapsed() > std::time::Duration::from_secs(8) {
                break;
            }
            let mut avail: u32 = 0;
            let q_ok = unsafe { WinHttpQueryDataAvailable(request.0, &mut avail) };
            if q_ok == 0 || avail == 0 {
                break;
            }
            let remaining = max_bytes.saturating_sub(body.len());
            if remaining == 0 {
                break;
            }
            let chunk_len = (avail as usize).min(65536).min(remaining);
            let mut chunk = vec![0u8; chunk_len];
            let mut downloaded: u32 = 0;
            let r_ok = unsafe {
                WinHttpReadData(
                    request.0,
                    chunk.as_mut_ptr().cast::<c_void>(),
                    chunk_len as u32,
                    &mut downloaded,
                )
            };
            if r_ok == 0 || downloaded == 0 {
                break;
            }
            body.extend_from_slice(&chunk[..downloaded as usize]);
            if stop_at_head_close && body.len() > 4096 {
                let tail_slice = String::from_utf8_lossy(&body);
                if tail_slice.to_ascii_lowercase().contains("</head>") {
                    break;
                }
            }
        }

        Ok((status_code, location, content_type, body))
    }

    pub fn fetch_with_ssrf_redirects(
        start: &ParsedHttpUrl,
        accept_header: &str,
        max_bytes: usize,
        stop_at_head_close: bool,
    ) -> Result<FetchedResource, String> {
        let mut current = start.clone();
        for _hop in 0..=MAX_REDIRECT_HOPS {
            let (status_code, location, content_type, bytes) =
                fetch_single_hop(&current, accept_header, max_bytes, stop_at_head_close)?;
            if matches!(status_code, 301 | 302 | 303 | 307 | 308) {
                let loc = location
                    .ok_or_else(|| "Redirect response missing Location header.".to_string())?;
                let resolved_str = resolve_relative_url(&current, &loc)
                    .ok_or_else(|| "Invalid redirect Location URL.".to_string())?;
                current = parse_and_validate_http_url(&resolved_str)?;
                continue;
            }
            return Ok(FetchedResource {
                final_url: current,
                status_code,
                content_type,
                bytes,
            });
        }
        Err("Too many redirects while fetching website metadata.".to_string())
    }

    pub fn open_external_url_shell(parsed: &ParsedHttpUrl) -> Result<(), String> {
        let url_w = wide(&parsed.canonical_url);
        let op_w = wide("open");
        let code = unsafe {
            ShellExecuteW(
                ptr::null_mut(),
                op_w.as_ptr(),
                url_w.as_ptr(),
                ptr::null(),
                ptr::null(),
                1, // SW_SHOWNORMAL
            )
        };
        if code <= 32 {
            return Err(format!(
                "Windows ShellExecuteW failed launching external link (code {code})."
            ));
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod win_http_links {
    use super::*;
    pub struct FetchedResource {
        pub final_url: ParsedHttpUrl,
        pub status_code: u32,
        pub content_type: Option<String>,
        pub bytes: Vec<u8>,
    }
    pub fn fetch_with_ssrf_redirects(
        _start: &ParsedHttpUrl,
        _accept_header: &str,
        _max_bytes: usize,
        _stop_at_head_close: bool,
    ) -> Result<FetchedResource, String> {
        Err("Metadata fetching via WinHTTP is only available on Windows.".to_string())
    }
    pub fn open_external_url_shell(_parsed: &ParsedHttpUrl) -> Result<(), String> {
        Err("External URL launcher is only implemented for Windows.".to_string())
    }
}

pub fn resolve_relative_url(base: &ParsedHttpUrl, raw_ref: &str) -> Option<String> {
    let ref_trimmed = raw_ref.trim();
    if ref_trimmed.is_empty()
        || ref_trimmed.starts_with('#')
        || ref_trimmed.to_ascii_lowercase().starts_with("data:")
        || ref_trimmed.to_ascii_lowercase().starts_with("javascript:")
        || ref_trimmed.to_ascii_lowercase().starts_with("mailto:")
    {
        return None;
    }
    if ref_trimmed.starts_with("https://") || ref_trimmed.starts_with("http://") {
        return Some(ref_trimmed.to_string());
    }
    if let Some(rest) = ref_trimmed.strip_prefix("//") {
        return Some(format!("{}://{}", base.scheme, rest));
    }
    if ref_trimmed.starts_with('/') {
        return Some(format!("{}{}", base.origin, ref_trimmed));
    }
    let base_path = base.path_and_query.split('?').next().unwrap_or("/");
    let dir = match base_path.rfind('/') {
        Some(idx) => &base_path[..=idx],
        None => "/",
    };
    let (raw_rel_path, raw_query) = match ref_trimmed.split_once('?') {
        Some((p, q)) => (p, Some(q)),
        None => (ref_trimmed, None),
    };
    let combined = format!("{dir}{raw_rel_path}");
    let mut stack: Vec<&str> = Vec::new();
    for seg in combined.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                stack.pop();
            }
            s => stack.push(s),
        }
    }
    let clean_path = format!("/{}", stack.join("/"));
    match raw_query {
        Some(q) => Some(format!("{}{}?{}", base.origin, clean_path, q)),
        None => Some(format!("{}{}", base.origin, clean_path)),
    }
}

#[derive(Debug, Clone)]
pub struct DiscoveredIconCandidate {
    pub url: String,
    pub score: i32,
}

#[derive(Debug, Clone)]
pub struct HtmlMetadataInspection {
    pub icon_candidates: Vec<DiscoveredIconCandidate>,
    pub manifest_url: Option<String>,
}

fn parse_html_attributes(tag_body: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let bytes = tag_body.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        while i < bytes.len() && (bytes[i].is_ascii_whitespace() || bytes[i] == b'/') {
            i += 1;
        }
        let name_start = i;
        while i < bytes.len()
            && !bytes[i].is_ascii_whitespace()
            && bytes[i] != b'='
            && bytes[i] != b'>'
            && bytes[i] != b'/'
        {
            i += 1;
        }
        if i == name_start {
            i += 1;
            continue;
        }
        let name = String::from_utf8_lossy(&bytes[name_start..i])
            .to_ascii_lowercase();
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i < bytes.len() && bytes[i] == b'=' {
            i += 1;
            while i < bytes.len() && bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            if i < bytes.len() && (bytes[i] == b'"' || bytes[i] == b'\'') {
                let quote = bytes[i];
                i += 1;
                let val_start = i;
                while i < bytes.len() && bytes[i] != quote {
                    i += 1;
                }
                let val = String::from_utf8_lossy(&bytes[val_start..i]).to_string();
                map.insert(name, decode_basic_html_entities(&val));
                if i < bytes.len() && bytes[i] == quote {
                    i += 1;
                }
            } else {
                let val_start = i;
                while i < bytes.len() && !bytes[i].is_ascii_whitespace() && bytes[i] != b'>' {
                    i += 1;
                }
                let val = String::from_utf8_lossy(&bytes[val_start..i]).to_string();
                map.insert(name, decode_basic_html_entities(&val));
            }
        } else {
            map.insert(name, String::new());
        }
    }
    map
}

fn decode_basic_html_entities(input: &str) -> String {
    input
        .replace("&amp;", "&")
        .replace("&#38;", "&")
        .replace("&#x2F;", "/")
        .replace("&#x2f;", "/")
}

fn parse_icon_max_dimension(sizes: &str) -> i32 {
    if sizes.eq_ignore_ascii_case("any") {
        return 512;
    }
    let mut best = 0i32;
    for tok in sizes.split_whitespace() {
        if let Some((w_str, h_str)) = tok.split_once(|c: char| c == 'x' || c == 'X') {
            if let (Ok(w), Ok(h)) = (w_str.parse::<i32>(), h_str.parse::<i32>()) {
                best = best.max(w.min(h));
            }
        }
    }
    best
}

pub fn inspect_html_for_icons(base_url: &ParsedHttpUrl, html: &str) -> HtmlMetadataInspection {
    let head_end = html
        .to_ascii_lowercase()
        .find("</head>")
        .map(|i| (i + 7).min(html.len()))
        .unwrap_or_else(|| html.len().min(131072));
    let head_slice = &html[..head_end];
    let lower = head_slice.to_ascii_lowercase();

    // Check optional <base href="...">
    let mut effective_base = base_url.clone();
    let mut search_pos = 0usize;
    while let Some(rel_idx) = lower[search_pos..].find("<base") {
        let abs = search_pos + rel_idx;
        if let Some(gt) = head_slice[abs..].find('>') {
            let tag = &head_slice[abs + 5..abs + gt];
            let attrs = parse_html_attributes(tag);
            if let Some(href) = attrs.get("href") {
                if let Some(resolved) = resolve_relative_url(base_url, href) {
                    if let Ok(parsed) = parse_and_validate_http_url(&resolved) {
                        effective_base = parsed;
                        break;
                    }
                }
            }
            search_pos = abs + gt + 1;
        } else {
            break;
        }
    }

    let mut icon_candidates = Vec::<DiscoveredIconCandidate>::new();
    let mut manifest_url: Option<String> = None;

    let mut pos = 0usize;
    while let Some(rel_idx) = lower[pos..].find("<link") {
        let abs = pos + rel_idx;
        let next_ch = lower.as_bytes().get(abs + 5).copied().unwrap_or(b' ');
        if !next_ch.is_ascii_whitespace() && next_ch != b'/' && next_ch != b'>' {
            pos = abs + 5;
            continue;
        }
        let Some(gt) = head_slice[abs..].find('>') else {
            break;
        };
        let attrs = parse_html_attributes(&head_slice[abs + 5..abs + gt]);
        pos = abs + gt + 1;

        let Some(rel_raw) = attrs.get("rel") else {
            continue;
        };
        let Some(href_raw) = attrs.get("href") else {
            continue;
        };
        let Some(resolved) = resolve_relative_url(&effective_base, href_raw) else {
            continue;
        };

        let rel_tokens: Vec<&str> = rel_raw.split_whitespace().collect();
        let has_rel = |target: &str| rel_tokens.iter().any(|t| t.eq_ignore_ascii_case(target));

        if has_rel("manifest") && manifest_url.is_none() {
            manifest_url = Some(resolved);
            continue;
        }

        let is_apple_touch =
            has_rel("apple-touch-icon") || has_rel("apple-touch-icon-precomposed");
        let is_icon = has_rel("icon") || has_rel("shortcut");
        let is_fluid = has_rel("fluid-icon");

        if !is_apple_touch && !is_icon && !is_fluid {
            continue;
        }

        let mut score = if is_apple_touch {
            80
        } else if is_fluid {
            70
        } else {
            55
        };

        if let Some(sizes) = attrs.get("sizes") {
            let dim = parse_icon_max_dimension(sizes);
            if dim >= 180 {
                score += 45;
            } else if dim >= 120 {
                score += 38;
            } else if dim >= 64 {
                score += 28;
            } else if dim >= 32 {
                score += 14;
            } else if dim > 0 {
                score -= 5;
            }
        }

        let type_lower = attrs
            .get("type")
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        let url_lower = resolved.to_ascii_lowercase();
        if type_lower.contains("png") || url_lower.ends_with(".png") {
            score += 20;
        } else if type_lower.contains("svg") || url_lower.ends_with(".svg") {
            score += 22;
        } else if type_lower.contains("webp") || url_lower.ends_with(".webp") {
            score += 18;
        } else if url_lower.contains(".ico") {
            score -= 6;
        }

        icon_candidates.push(DiscoveredIconCandidate {
            url: resolved,
            score,
        });
    }

    HtmlMetadataInspection {
        icon_candidates,
        manifest_url,
    }
}

pub fn inspect_manifest_for_icons(
    manifest_url: &ParsedHttpUrl,
    manifest_json: &str,
) -> Vec<DiscoveredIconCandidate> {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(manifest_json) else {
        return Vec::new();
    };
    let Some(icons) = val.get("icons").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in icons {
        let Some(src) = item.get("src").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(resolved) = resolve_relative_url(manifest_url, src) else {
            continue;
        };
        let sizes = item
            .get("sizes")
            .and_then(|v| v.as_str())
            .unwrap_or_default();
        let mime = item
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        let dim = parse_icon_max_dimension(sizes);
        let mut score = 75;
        if dim >= 192 && dim <= 512 {
            score += 55;
        } else if dim >= 96 {
            score += 42;
        } else if dim >= 48 {
            score += 25;
        }
        if mime.contains("png") || resolved.to_ascii_lowercase().ends_with(".png") {
            score += 20;
        } else if mime.contains("svg") || resolved.to_ascii_lowercase().ends_with(".svg") {
            score += 24;
        }
        out.push(DiscoveredIconCandidate {
            url: resolved,
            score,
        });
    }
    out
}

pub fn sniff_and_validate_icon_bytes(
    bytes: &[u8],
    content_type: Option<&str>,
) -> Option<(&'static str, &'static str)> {
    if bytes.is_empty() || bytes.len() > MAX_ICON_BYTES {
        return None;
    }
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some(("image/png", "png"));
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some(("image/jpeg", "jpg"));
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some(("image/gif", "gif"));
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(("image/webp", "webp"));
    }
    // ICO or CUR header: 2 reserved zero bytes, type 1 (ICO) or 2 (CUR), count >= 1
    if bytes.len() >= 22
        && bytes[0] == 0
        && bytes[1] == 0
        && (bytes[2] == 1 || bytes[2] == 2)
        && bytes[3] == 0
        && (u16::from_le_bytes([bytes[4], bytes[5]]) >= 1)
    {
        return Some(("image/x-icon", "ico"));
    }

    // Careful SVG validation: allow only valid XML/SVG without embedded HTML scripts or event attributes
    let ct_svg = content_type
        .map(|s| s.to_ascii_lowercase().contains("svg"))
        .unwrap_or(false);
    let prefix = String::from_utf8_lossy(&bytes[..bytes.len().min(2048)]).to_ascii_lowercase();
    let trimmed = prefix.trim_start();
    if (trimmed.starts_with("<svg") || (trimmed.starts_with("<?xml") && prefix.contains("<svg")))
        && (ct_svg || trimmed.starts_with("<svg") || prefix.contains("http://www.w3.org/2000/svg"))
    {
        let full_lower = String::from_utf8_lossy(bytes).to_ascii_lowercase();
        if full_lower.contains("<script")
            || full_lower.contains("<foreignobject")
            || full_lower.contains("javascript:")
            || full_lower.contains("onload=")
            || full_lower.contains("onerror=")
            || full_lower.contains("onclick=")
        {
            return None;
        }
        return Some(("image/svg+xml", "svg"));
    }
    None
}

pub fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((n >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(n & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn read_icon_data_url(
    icon_dir: &Path,
    icon_rel_path: Option<&str>,
    icon_mime: Option<&str>,
) -> Option<String> {
    let rel = icon_rel_path?;
    let mime = icon_mime?;
    // Strict relative-filename check prevents directory traversal
    if rel.contains('/') || rel.contains('\\') || rel.contains("..") {
        return None;
    }
    let full = icon_dir.join(rel);
    let bytes = fs::read(full).ok()?;
    if bytes.is_empty() || bytes.len() > MAX_ICON_BYTES {
        return None;
    }
    Some(format!("data:{mime};base64,{}", encode_base64(&bytes)))
}

pub fn links_icon_dir(store: &LearningStore) -> PathBuf {
    let root = store.vault_dir.parent().unwrap_or(&store.vault_dir);
    root.join("link_icons")
}

fn list_categories_inner(conn: &rusqlite::Connection) -> Result<Vec<LinkCategoryDto>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT c.id, c.name, c.is_default, c.sort_order,
                    COALESCE((SELECT COUNT(*) FROM saved_links l WHERE l.category_id = c.id), 0) AS link_count,
                    c.created_at_utc, c.updated_at_utc
             FROM link_categories c
             ORDER BY c.sort_order ASC, LOWER(c.name) ASC;",
        )
        .map_err(|e| format!("Failed preparing category query: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok(LinkCategoryDto {
                id: r.get(0)?,
                name: r.get(1)?,
                is_default: r.get::<_, i64>(2)? != 0,
                sort_order: r.get(3)?,
                link_count: r.get(4)?,
                created_at_utc: r.get(5)?,
                updated_at_utc: r.get(6)?,
            })
        })
        .map_err(|e| format!("Failed querying link categories: {e}"))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("Failed reading link category row: {e}"))?);
    }
    Ok(out)
}

fn link_from_row(
    r: &rusqlite::Row<'_>,
    icon_dir: &Path,
) -> rusqlite::Result<SavedLinkDto> {
    let icon_path: Option<String> = r.get(6)?;
    let icon_mime: Option<String> = r.get(7)?;
    let icon_status: String = r.get(8)?;
    let icon_data_url = read_icon_data_url(icon_dir, icon_path.as_deref(), icon_mime.as_deref());
    Ok(SavedLinkDto {
        id: r.get(0)?,
        category_id: r.get(1)?,
        name: r.get(2)?,
        url: r.get(3)?,
        domain: r.get(4)?,
        sort_order: r.get(5)?,
        icon_path,
        icon_mime,
        icon_status,
        icon_data_url,
        created_at_utc: r.get(9)?,
        updated_at_utc: r.get(10)?,
    })
}

fn get_link_by_id_inner(
    conn: &rusqlite::Connection,
    icon_dir: &Path,
    link_id: &str,
) -> Result<SavedLinkDto, String> {
    conn.query_row(
        "SELECT id, category_id, name, url, domain, sort_order, icon_path, icon_mime, icon_status, created_at_utc, updated_at_utc
         FROM saved_links
         WHERE id = ?1;",
        params![link_id],
        |r| link_from_row(r, icon_dir),
    )
    .map_err(|e| format!("Saved link not found: {e}"))
}

pub fn list_links_workspace(store: &LearningStore) -> Result<LinksWorkspaceDto, String> {
    let _guard = store.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
    let conn = store.open_conn()?;
    let icon_dir = links_icon_dir(store);
    let categories = list_categories_inner(&conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, category_id, name, url, domain, sort_order, icon_path, icon_mime, icon_status, created_at_utc, updated_at_utc
             FROM saved_links
             ORDER BY category_id ASC, sort_order ASC, LOWER(name) ASC, created_at_utc DESC;",
        )
        .map_err(|e| format!("Failed preparing saved links query: {e}"))?;
    let rows = stmt
        .query_map([], |r| link_from_row(r, &icon_dir))
        .map_err(|e| format!("Failed querying saved links: {e}"))?;
    let mut links = Vec::new();
    for r in rows {
        links.push(r.map_err(|e| format!("Failed reading saved link row: {e}"))?);
    }
    Ok(LinksWorkspaceDto { categories, links })
}

pub fn reorder_saved_links(
    store: &LearningStore,
    input: ReorderSavedLinksInput,
) -> Result<(), String> {
    let _guard = store.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
    let now = now_utc_iso(input.now_utc.as_deref());
    let mut conn = store.open_conn()?;

    let category_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM link_categories WHERE id = ?1;",
            params![input.category_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed checking link category: {e}"))?;
    if category_exists.is_none() {
        return Err("Selected category does not exist.".to_string());
    }

    let existing_ids = {
        let mut stmt = conn
            .prepare("SELECT id FROM saved_links WHERE category_id = ?1;")
            .map_err(|e| format!("Failed preparing category link order: {e}"))?;
        let rows = stmt
            .query_map(params![input.category_id], |r| r.get::<_, String>(0))
            .map_err(|e| format!("Failed reading category link order: {e}"))?;
        let mut ids = Vec::new();
        for row in rows {
            ids.push(row.map_err(|e| format!("Failed reading saved link ID: {e}"))?);
        }
        ids
    };

    let expected: HashSet<String> = existing_ids.into_iter().collect();
    let received: HashSet<String> = input.ordered_link_ids.iter().cloned().collect();
    if expected != received || received.len() != input.ordered_link_ids.len() {
        return Err(
            "The reorder request must contain every saved link in this category exactly once."
                .to_string(),
        );
    }

    let tx = conn
        .transaction()
        .map_err(|e| format!("Failed starting link reorder transaction: {e}"))?;
    for (index, link_id) in input.ordered_link_ids.iter().enumerate() {
        let sort_order = ((index as i64) + 1) * 10;
        let changed = tx
            .execute(
                "UPDATE saved_links SET sort_order = ?1, updated_at_utc = ?2
                 WHERE id = ?3 AND category_id = ?4;",
                params![sort_order, now, link_id, input.category_id],
            )
            .map_err(|e| format!("Failed updating saved link order: {e}"))?;
        if changed != 1 {
            return Err("A saved link changed while its order was being updated.".to_string());
        }
    }
    tx.commit()
        .map_err(|e| format!("Failed committing link order: {e}"))?;
    Ok(())
}

pub fn create_link_category(
    store: &LearningStore,
    input: CreateLinkCategoryInput,
) -> Result<LinkCategoryDto, String> {
    let _guard = store.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
    let (clean_name, norm_name) = normalize_category_name(&input.name)?;
    let now = now_utc_iso(input.now_utc.as_deref());
    let conn = store.open_conn()?;

    let dup: Option<String> = conn
        .query_row(
            "SELECT id FROM link_categories WHERE normalized_name = ?1;",
            params![norm_name],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed checking category uniqueness: {e}"))?;
    if dup.is_some() {
        return Err(format!("Category \"{clean_name}\" already exists."));
    }

    let max_sort: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(sort_order), 50) FROM link_categories;",
            [],
            |r| r.get(0),
        )
        .unwrap_or(50);
    let id = generate_id("cat", &norm_name);
    conn.execute(
        "INSERT INTO link_categories (id, name, normalized_name, is_default, sort_order, created_at_utc, updated_at_utc)
         VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6);",
        params![id, clean_name, norm_name, max_sort + 10, now, now],
    )
    .map_err(|e| format!("Failed creating category: {e}"))?;

    Ok(LinkCategoryDto {
        id,
        name: clean_name,
        is_default: false,
        sort_order: max_sort + 10,
        link_count: 0,
        created_at_utc: now.clone(),
        updated_at_utc: now,
    })
}

pub fn rename_link_category(
    store: &LearningStore,
    input: RenameLinkCategoryInput,
) -> Result<LinkCategoryDto, String> {
    let _guard = store.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
    let (clean_name, norm_name) = normalize_category_name(&input.name)?;
    let now = now_utc_iso(input.now_utc.as_deref());
    let conn = store.open_conn()?;

    let exists: Option<String> = conn
        .query_row(
            "SELECT id FROM link_categories WHERE id = ?1;",
            params![input.category_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed checking category existence: {e}"))?;
    if exists.is_none() {
        return Err("Selected category does not exist.".to_string());
    }

    let conflict: Option<String> = conn
        .query_row(
            "SELECT id FROM link_categories WHERE normalized_name = ?1 AND id <> ?2;",
            params![norm_name, input.category_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed checking category rename conflict: {e}"))?;
    if conflict.is_some() {
        return Err(format!("Another category named \"{clean_name}\" already exists."));
    }

    conn.execute(
        "UPDATE link_categories SET name = ?1, normalized_name = ?2, updated_at_utc = ?3 WHERE id = ?4;",
        params![clean_name, norm_name, now, input.category_id],
    )
    .map_err(|e| format!("Failed renaming category: {e}"))?;

    let cats = list_categories_inner(&conn)?;
    cats.into_iter()
        .find(|c| c.id == input.category_id)
        .ok_or_else(|| "Updated category could not be reloaded.".to_string())
}

pub fn delete_link_category(
    store: &LearningStore,
    input: DeleteLinkCategoryInput,
) -> Result<(), String> {
    let _guard = store.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
    let now = now_utc_iso(input.now_utc.as_deref());
    let mut conn = store.open_conn()?;

    let total_cats: i64 = conn
        .query_row("SELECT COUNT(*) FROM link_categories;", [], |r| r.get(0))
        .unwrap_or(0);
    if total_cats <= 1 {
        return Err("At least one category must remain in Links.".to_string());
    }

    let exists: Option<String> = conn
        .query_row(
            "SELECT id FROM link_categories WHERE id = ?1;",
            params![input.category_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed verifying category: {e}"))?;
    if exists.is_none() {
        return Err("Category not found.".to_string());
    }

    let link_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM saved_links WHERE category_id = ?1;",
            params![input.category_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let tx = conn
        .transaction()
        .map_err(|e| format!("Failed starting category delete transaction: {e}"))?;

    if link_count > 0 {
        let target_id = input
            .move_links_to_category_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                "Select a destination category to move this category's saved links before deleting.".to_string()
            })?;
        if target_id == input.category_id {
            return Err("Destination category must be different from the deleted category.".to_string());
        }
        let target_exists: Option<String> = tx
            .query_row(
                "SELECT id FROM link_categories WHERE id = ?1;",
                params![target_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed checking destination category: {e}"))?;
        if target_exists.is_none() {
            return Err("Destination category does not exist.".to_string());
        }
        tx.execute(
            "UPDATE saved_links SET category_id = ?1, updated_at_utc = ?2 WHERE category_id = ?3;",
            params![target_id, now, input.category_id],
        )
        .map_err(|e| format!("Failed moving links to destination category: {e}"))?;
    }

    tx.execute(
        "DELETE FROM link_categories WHERE id = ?1;",
        params![input.category_id],
    )
    .map_err(|e| format!("Failed deleting category: {e}"))?;

    tx.commit()
        .map_err(|e| format!("Failed committing category deletion: {e}"))?;
    Ok(())
}

pub fn add_saved_link(
    store: &LearningStore,
    input: AddSavedLinkInput,
) -> Result<SavedLinkDto, String> {
    let _guard = store.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
    let clean_name = normalize_link_name(&input.name)?;
    let parsed = parse_and_validate_http_url(&input.url)?;
    let now = now_utc_iso(input.now_utc.as_deref());
    let conn = store.open_conn()?;
    let icon_dir = links_icon_dir(store);

    let cat_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM link_categories WHERE id = ?1;",
            params![input.category_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed checking category: {e}"))?;
    if cat_exists.is_none() {
        return Err("Selected category does not exist.".to_string());
    }

    let dup: Option<(String, String)> = conn
        .query_row(
            "SELECT name, (SELECT c.name FROM link_categories c WHERE c.id = saved_links.category_id)
             FROM saved_links WHERE normalized_url = ?1;",
            params![parsed.normalized_url],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| format!("Failed checking duplicate link URL: {e}"))?;
    if let Some((existing_name, existing_cat)) = dup {
        return Err(format!(
            "This website is already saved as \"{existing_name}\" in {existing_cat}."
        ));
    }

    // Reuse locally cached domain icon immediately if available on disk
    let cached: Option<(String, String, Option<String>)> = conn
        .query_row(
            "SELECT icon_path, icon_mime, icon_source_url FROM link_icon_cache WHERE domain = ?1;",
            params![parsed.display_domain],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|_| ())
        .ok()
        .flatten();

    let (icon_path, icon_mime, icon_source_url, icon_status) = match cached {
        Some((p, m, src)) if read_icon_data_url(&icon_dir, Some(&p), Some(&m)).is_some() => {
            (Some(p), Some(m), src, "ready".to_string())
        }
        _ => (None, None, None, "pending".to_string()),
    };

    let next_sort_order: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(sort_order), 0) + 10 FROM saved_links WHERE category_id = ?1;",
            params![input.category_id],
            |r| r.get(0),
        )
        .map_err(|e| format!("Failed determining saved link position: {e}"))?;

    let id = generate_id("lnk", &parsed.normalized_url);
    conn.execute(
        "INSERT INTO saved_links (
            id, category_id, name, url, normalized_url, domain, sort_order,
            icon_path, icon_mime, icon_source_url, icon_status, created_at_utc, updated_at_utc
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13);",
        params![
            id,
            input.category_id,
            clean_name,
            parsed.canonical_url,
            parsed.normalized_url,
            parsed.display_domain,
            next_sort_order,
            icon_path,
            icon_mime,
            icon_source_url,
            icon_status,
            now,
            now
        ],
    )
    .map_err(|e| format!("Failed saving link: {e}"))?;

    get_link_by_id_inner(&conn, &icon_dir, &id)
}

pub fn update_saved_link(
    store: &LearningStore,
    input: UpdateSavedLinkInput,
) -> Result<SavedLinkDto, String> {
    let _guard = store.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
    let clean_name = normalize_link_name(&input.name)?;
    let parsed = parse_and_validate_http_url(&input.url)?;
    let now = now_utc_iso(input.now_utc.as_deref());
    let conn = store.open_conn()?;
    let icon_dir = links_icon_dir(store);

    let (prev_domain, prev_category_id, prev_sort_order): (String, String, i64) = conn
        .query_row(
            "SELECT domain, category_id, sort_order FROM saved_links WHERE id = ?1;",
            params![input.link_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|_| "Saved link not found.".to_string())?;

    let cat_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM link_categories WHERE id = ?1;",
            params![input.category_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed checking destination category: {e}"))?;
    if cat_exists.is_none() {
        return Err("Selected category does not exist.".to_string());
    }

    let next_sort_order = if prev_category_id == input.category_id {
        prev_sort_order
    } else {
        conn.query_row(
            "SELECT COALESCE(MAX(sort_order), 0) + 10 FROM saved_links WHERE category_id = ?1;",
            params![input.category_id],
            |r| r.get(0),
        )
        .map_err(|e| format!("Failed determining destination link position: {e}"))?
    };

    let dup: Option<String> = conn
        .query_row(
            "SELECT name FROM saved_links WHERE normalized_url = ?1 AND id <> ?2;",
            params![parsed.normalized_url, input.link_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed checking duplicate link URL: {e}"))?;
    if let Some(existing_name) = dup {
        return Err(format!(
            "Another link (\"{existing_name}\") already uses this website URL."
        ));
    }

    if prev_domain != parsed.display_domain {
        let cached: Option<(String, String, Option<String>)> = conn
            .query_row(
                "SELECT icon_path, icon_mime, icon_source_url FROM link_icon_cache WHERE domain = ?1;",
                params![parsed.display_domain],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .ok()
            .flatten();
        let (icon_path, icon_mime, icon_source_url, icon_status) = match cached {
            Some((p, m, src)) if read_icon_data_url(&icon_dir, Some(&p), Some(&m)).is_some() => {
                (Some(p), Some(m), src, "ready".to_string())
            }
            _ => (None, None, None, "pending".to_string()),
        };
        conn.execute(
            "UPDATE saved_links
             SET category_id = ?1, name = ?2, url = ?3, normalized_url = ?4, domain = ?5,
                 icon_path = ?6, icon_mime = ?7, icon_source_url = ?8, icon_status = ?9,
                 sort_order = ?10, updated_at_utc = ?11
             WHERE id = ?12;",
            params![
                input.category_id,
                clean_name,
                parsed.canonical_url,
                parsed.normalized_url,
                parsed.display_domain,
                icon_path,
                icon_mime,
                icon_source_url,
                icon_status,
                next_sort_order,
                now,
                input.link_id
            ],
        )
        .map_err(|e| format!("Failed updating saved link: {e}"))?;
    } else {
        conn.execute(
            "UPDATE saved_links
             SET category_id = ?1, name = ?2, url = ?3, normalized_url = ?4,
                 sort_order = ?5, updated_at_utc = ?6
             WHERE id = ?7;",
            params![
                input.category_id,
                clean_name,
                parsed.canonical_url,
                parsed.normalized_url,
                next_sort_order,
                now,
                input.link_id
            ],
        )
        .map_err(|e| format!("Failed updating saved link: {e}"))?;
    }

    get_link_by_id_inner(&conn, &icon_dir, &input.link_id)
}

pub fn delete_saved_link(store: &LearningStore, link_id: &str) -> Result<(), String> {
    let _guard = store.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
    let conn = store.open_conn()?;
    let changed = conn
        .execute("DELETE FROM saved_links WHERE id = ?1;", params![link_id])
        .map_err(|e| format!("Failed deleting saved link: {e}"))?;
    if changed == 0 {
        return Err("Saved link not found.".to_string());
    }
    Ok(())
}

/// Attempts SSRF-safe bounded metadata + favicon/icon retrieval for a saved link without holding
/// the DB lock across network I/O. Never fails link persistence if the remote host has no usable icon.
pub fn refresh_link_icon(
    store: &LearningStore,
    link_id: &str,
    force: bool,
) -> Result<SavedLinkDto, String> {
    let (url_str, domain, icon_dir, cached_hit): (
        String,
        String,
        PathBuf,
        Option<(String, String, Option<String>)>,
    ) = {
        let _guard = store.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = store.open_conn()?;
        let dir = links_icon_dir(store);
        let (url, dom, existing_path, existing_mime): (
            String,
            String,
            Option<String>,
            Option<String>,
        ) = conn
            .query_row(
                "SELECT url, domain, icon_path, icon_mime FROM saved_links WHERE id = ?1;",
                params![link_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .map_err(|_| "Saved link not found.".to_string())?;

        if !force && read_icon_data_url(&dir, existing_path.as_deref(), existing_mime.as_deref()).is_some()
        {
            return get_link_by_id_inner(&conn, &dir, link_id);
        }

        let cache_row: Option<(String, String, Option<String>)> = if force {
            None
        } else {
            conn.query_row(
                "SELECT icon_path, icon_mime, icon_source_url FROM link_icon_cache WHERE domain = ?1;",
                params![dom],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .ok()
            .flatten()
        };
        (url, dom, dir, cache_row)
    };

    if let Some((c_path, c_mime, c_src)) = cached_hit {
        if read_icon_data_url(&icon_dir, Some(&c_path), Some(&c_mime)).is_some() {
            let _guard = store.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
            let conn = store.open_conn()?;
            conn.execute(
                "UPDATE saved_links SET icon_path = ?1, icon_mime = ?2, icon_source_url = ?3, icon_status = 'ready' WHERE id = ?4;",
                params![c_path, c_mime, c_src, link_id],
            )
            .map_err(|e| format!("Failed linking cached website icon: {e}"))?;
            return get_link_by_id_inner(&conn, &icon_dir, link_id);
        }
    }

    let parsed = parse_and_validate_http_url(&url_str)?;
    let fetched = retrieve_best_website_icon(&parsed);

    let _guard = store.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
    let conn = store.open_conn()?;
    let now = now_utc_iso(None);

    if let Some((bytes, mime, ext, source_url)) = fetched {
        fs::create_dir_all(&icon_dir)
            .map_err(|e| format!("Failed creating local link_icons cache directory: {e}"))?;
        let filename = format!("{}_{}.{}", sanitize_domain_prefix(&domain), fnv1a_hex(&domain), ext);
        let full_path = icon_dir.join(&filename);
        fs::write(&full_path, &bytes)
            .map_err(|e| format!("Failed writing cached icon to disk: {e}"))?;

        conn.execute(
            "INSERT INTO link_icon_cache (domain, icon_path, icon_mime, icon_source_url, fetched_at_utc)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(domain) DO UPDATE SET
               icon_path = excluded.icon_path,
               icon_mime = excluded.icon_mime,
               icon_source_url = excluded.icon_source_url,
               fetched_at_utc = excluded.fetched_at_utc;",
            params![domain, filename, mime, source_url, now],
        )
        .map_err(|e| format!("Failed updating icon cache index: {e}"))?;

        conn.execute(
            "UPDATE saved_links
             SET icon_path = ?1, icon_mime = ?2, icon_source_url = ?3, icon_status = 'ready', updated_at_utc = ?4
             WHERE id = ?5;",
            params![filename, mime, source_url, now, link_id],
        )
        .map_err(|e| format!("Failed attaching icon to saved link: {e}"))?;
    } else {
        conn.execute(
            "UPDATE saved_links SET icon_status = 'fallback', updated_at_utc = ?1 WHERE id = ?2;",
            params![now, link_id],
        )
        .map_err(|e| format!("Failed marking icon fallback status: {e}"))?;
    }

    get_link_by_id_inner(&conn, &icon_dir, link_id)
}

fn retrieve_best_website_icon(
    target: &ParsedHttpUrl,
) -> Option<(Vec<u8>, &'static str, &'static str, String)> {
    let mut candidates = Vec::<DiscoveredIconCandidate>::new();
    let mut base_for_favicon = target.clone();

    if let Ok(page) = win_http_links::fetch_with_ssrf_redirects(
        target,
        "Accept: text/html,application/xhtml+xml;q=0.9,*/*;q=0.5\r\n",
        MAX_HTML_BYTES,
        true,
    ) {
        base_for_favicon = page.final_url.clone();
        if page.status_code < 400 && !page.bytes.is_empty() {
            let html = String::from_utf8_lossy(&page.bytes);
            let meta = inspect_html_for_icons(&page.final_url, &html);
            candidates.extend(meta.icon_candidates);

            if let Some(manifest_str) = meta.manifest_url {
                if let Ok(manifest_parsed) = parse_and_validate_http_url(&manifest_str) {
                    if let Ok(manifest_res) = win_http_links::fetch_with_ssrf_redirects(
                        &manifest_parsed,
                        "Accept: application/manifest+json,application/json;q=0.9,*/*;q=0.5\r\n",
                        MAX_MANIFEST_BYTES,
                        false,
                    ) {
                        if manifest_res.status_code < 400 && !manifest_res.bytes.is_empty() {
                            let m_txt = String::from_utf8_lossy(&manifest_res.bytes);
                            candidates.extend(inspect_manifest_for_icons(
                                &manifest_res.final_url,
                                &m_txt,
                            ));
                        }
                    }
                }
            }
        }
    }

    // Standard /favicon.ico fallback on final origin & initial origin
    candidates.push(DiscoveredIconCandidate {
        url: format!("{}/favicon.ico", base_for_favicon.origin),
        score: 10,
    });
    if target.origin != base_for_favicon.origin {
        candidates.push(DiscoveredIconCandidate {
            url: format!("{}/favicon.ico", target.origin),
            score: 8,
        });
    }

    candidates.sort_by(|a, b| b.score.cmp(&a.score));
    let mut seen = HashSet::<String>::new();
    let mut attempts = 0usize;
    for cand in candidates {
        if !seen.insert(cand.url.clone()) {
            continue;
        }
        if attempts >= 6 {
            break;
        }
        let Ok(icon_parsed) = parse_and_validate_http_url(&cand.url) else {
            continue;
        };
        attempts += 1;
        let Ok(icon_res) = win_http_links::fetch_with_ssrf_redirects(
            &icon_parsed,
            "Accept: image/png,image/svg+xml,image/webp,image/x-icon,image/*;q=0.9,*/*;q=0.5\r\n",
            MAX_ICON_BYTES,
            false,
        ) else {
            continue;
        };
        if icon_res.status_code >= 400 {
            continue;
        }
        if let Some((mime, ext)) =
            sniff_and_validate_icon_bytes(&icon_res.bytes, icon_res.content_type.as_deref())
        {
            return Some((icon_res.bytes, mime, ext, icon_res.final_url.canonical_url));
        }
    }

    None
}

pub fn open_external_link(url: &str) -> Result<(), String> {
    let parsed = parse_and_validate_http_url(url)?;
    win_http_links::open_external_url_shell(&parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_store(name: &str) -> (PathBuf, LearningStore) {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("me_links_test_{name}_{nanos}"));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let store = LearningStore::new(&dir);
        (dir, store)
    }

    #[test]
    fn reorders_saved_links_persistently_and_rejects_incomplete_or_cross_category_orders() {
        let (dir, store) = test_store("reorder");

        let first = add_saved_link(
            &store,
            AddSavedLinkInput {
                category_id: "cat_entertainment".into(),
                name: "Alpha".into(),
                url: "https://alpha.example.com".into(),
                now_utc: Some("2026-12-14T10:00:00Z".into()),
            },
        )
        .unwrap();
        let second = add_saved_link(
            &store,
            AddSavedLinkInput {
                category_id: "cat_entertainment".into(),
                name: "Bravo".into(),
                url: "https://bravo.example.com".into(),
                now_utc: Some("2026-12-14T10:01:00Z".into()),
            },
        )
        .unwrap();
        let third = add_saved_link(
            &store,
            AddSavedLinkInput {
                category_id: "cat_entertainment".into(),
                name: "Charlie".into(),
                url: "https://charlie.example.com".into(),
                now_utc: Some("2026-12-14T10:02:00Z".into()),
            },
        )
        .unwrap();
        let work_link = add_saved_link(
            &store,
            AddSavedLinkInput {
                category_id: "cat_work".into(),
                name: "Work".into(),
                url: "https://work.example.com".into(),
                now_utc: Some("2026-12-14T10:03:00Z".into()),
            },
        )
        .unwrap();

        let desired = vec![third.id.clone(), first.id.clone(), second.id.clone()];
        reorder_saved_links(
            &store,
            ReorderSavedLinksInput {
                category_id: "cat_entertainment".into(),
                ordered_link_ids: desired.clone(),
                now_utc: Some("2026-12-14T10:04:00Z".into()),
            },
        )
        .unwrap();

        let workspace = list_links_workspace(&store).unwrap();
        let entertainment: Vec<&SavedLinkDto> = workspace
            .links
            .iter()
            .filter(|link| link.category_id == "cat_entertainment")
            .collect();
        assert_eq!(
            entertainment.iter().map(|link| link.id.clone()).collect::<Vec<_>>(),
            desired
        );
        assert_eq!(
            entertainment.iter().map(|link| link.sort_order).collect::<Vec<_>>(),
            vec![10, 20, 30]
        );

        assert!(reorder_saved_links(
            &store,
            ReorderSavedLinksInput {
                category_id: "cat_entertainment".into(),
                ordered_link_ids: vec![third.id.clone(), third.id.clone(), second.id.clone()],
                now_utc: None,
            },
        )
        .is_err());

        assert!(reorder_saved_links(
            &store,
            ReorderSavedLinksInput {
                category_id: "cat_entertainment".into(),
                ordered_link_ids: vec![work_link.id, first.id, second.id],
                now_utc: None,
            },
        )
        .is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn seeds_five_default_categories_and_persists_crud_safely() {
        let (dir, store) = test_store("categories");
        let ws = list_links_workspace(&store).unwrap();
        let names: Vec<String> = ws.categories.iter().map(|c| c.name.clone()).collect();
        assert_eq!(
            names,
            vec!["Entertainment", "Work", "Professional", "Learning", "Personal"]
        );

        // Create custom category & reject duplicate case-insensitively
        let created = create_link_category(
            &store,
            CreateLinkCategoryInput {
                name: "Research Papers".into(),
                now_utc: Some("2026-12-12T10:00:00Z".into()),
            },
        )
        .unwrap();
        assert!(create_link_category(
            &store,
            CreateLinkCategoryInput {
                name: "research papers".into(),
                now_utc: None,
            },
        )
        .is_err());

        let renamed = rename_link_category(
            &store,
            RenameLinkCategoryInput {
                category_id: created.id.clone(),
                name: "Papers".into(),
                now_utc: Some("2026-12-12T10:01:00Z".into()),
            },
        )
        .unwrap();
        assert_eq!(renamed.name, "Papers");

        // Save link in Papers, verify deleting without destination refuses, then move cleanly
        let link = add_saved_link(
            &store,
            AddSavedLinkInput {
                category_id: renamed.id.clone(),
                name: "GitHub".into(),
                url: "https://github.com/".into(),
                now_utc: Some("2026-12-12T10:02:00Z".into()),
            },
        )
        .unwrap();
        assert_eq!(link.url, "https://github.com");
        assert_eq!(link.domain, "github.com");

        assert!(delete_link_category(
            &store,
            DeleteLinkCategoryInput {
                category_id: renamed.id.clone(),
                move_links_to_category_id: None,
                now_utc: None,
            },
        )
        .is_err());

        delete_link_category(
            &store,
            DeleteLinkCategoryInput {
                category_id: renamed.id.clone(),
                move_links_to_category_id: Some("cat_work".into()),
                now_utc: Some("2026-12-12T10:03:00Z".into()),
            },
        )
        .unwrap();

        let ws2 = list_links_workspace(&store).unwrap();
        assert_eq!(ws2.links.len(), 1);
        assert_eq!(ws2.links[0].category_id, "cat_work");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn validates_urls_blocks_ssrf_and_prevents_duplicates() {
        assert!(parse_and_validate_http_url("https://www.youtube.com/").is_ok());
        assert!(parse_and_validate_http_url("http://example.com/docs?q=1#top").is_ok());
        assert!(parse_and_validate_http_url("").is_err());
        assert!(parse_and_validate_http_url("javascript:alert(1)").is_err());
        assert!(parse_and_validate_http_url("file:///C:/Windows/win.ini").is_err());
        assert!(parse_and_validate_http_url("https://user:pass@github.com").is_err());
        assert!(parse_and_validate_http_url("http://localhost:3000").is_err());
        assert!(parse_and_validate_http_url("http://127.0.0.1:8080").is_err());
        assert!(parse_and_validate_http_url("http://10.0.0.5").is_err());
        assert!(parse_and_validate_http_url("http://192.168.1.1").is_err());
        assert!(parse_and_validate_http_url("http://169.254.169.254/latest/meta-data").is_err());
        assert!(parse_and_validate_http_url("http://[::1]/").is_err());
        assert!(parse_and_validate_http_url("http://[::ffff:127.0.0.1]/").is_err());
        assert!(parse_and_validate_http_url("http://my-nas.local").is_err());

        let (dir, store) = test_store("dups");
        add_saved_link(
            &store,
            AddSavedLinkInput {
                category_id: "cat_work".into(),
                name: "GitHub".into(),
                url: "https://github.com".into(),
                now_utc: None,
            },
        )
        .unwrap();
        assert!(add_saved_link(
            &store,
            AddSavedLinkInput {
                category_id: "cat_learning".into(),
                name: "GitHub Dup".into(),
                url: "https://www.github.com/".into(),
                now_utc: None,
            },
        )
        .is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_html_icons_manifest_and_caches_icons_offline() {
        let base = parse_and_validate_http_url("https://example.org/app").unwrap();
        let html = r#"<!doctype html><html><head>
            <link rel="icon" href="/favicon.ico" sizes="16x16">
            <link rel='apple-touch-icon' sizes='180x180' href='/assets/touch-180.png'>
            <link rel="manifest" href="/site.webmanifest">
        </head><body></body></html>"#;
        let meta = inspect_html_for_icons(&base, html);
        assert_eq!(meta.manifest_url.as_deref(), Some("https://example.org/site.webmanifest"));
        assert_eq!(meta.icon_candidates.len(), 2);
        let touch = meta
            .icon_candidates
            .iter()
            .find(|c| c.url == "https://example.org/assets/touch-180.png")
            .unwrap();
        let ico = meta
            .icon_candidates
            .iter()
            .find(|c| c.url == "https://example.org/favicon.ico")
            .unwrap();
        assert!(touch.score > ico.score);

        let manifest = r#"{"icons":[{"src":"./icons/icon-192.png","sizes":"192x192","type":"image/png"}]}"#;
        let m_url = parse_and_validate_http_url("https://example.org/site.webmanifest").unwrap();
        let m_icons = inspect_manifest_for_icons(&m_url, manifest);
        assert_eq!(m_icons[0].url, "https://example.org/icons/icon-192.png");

        // Sniff PNG vs fake HTML
        let png = [0x89u8, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00];
        assert_eq!(
            sniff_and_validate_icon_bytes(&png, Some("image/png")),
            Some(("image/png", "png"))
        );
        assert_eq!(
            sniff_and_validate_icon_bytes(b"<html>404</html>", Some("text/html")),
            None
        );
        assert_eq!(
            sniff_and_validate_icon_bytes(b"<svg><script>alert(1)</script></svg>", Some("image/svg+xml")),
            None
        );
    }
}
