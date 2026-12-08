use rusqlite::params;
use serde::Serialize;

use crate::exam_store::{SaveTranscriptBundleInput, TranscriptEntryDto, TranscriptSourceDto};
use crate::learn_store::LearningStore;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredCs50LectureDto {
    pub week_number: u32,
    pub lecture_key: String,
    pub title: String,
    pub srt_url: String,
    pub txt_url: String,
    pub notes_url: String,
    pub estimated_duration_sec: u64,
    pub suggested_compilation_start_sec: u64,
    pub suggested_compilation_end_sec: u64,
    pub already_imported: bool,
    pub verified_mapping_status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cs50DiscoveryResult {
    pub course_id: String,
    pub track: String,
    pub track_label: String,
    pub is_compilation_course: bool,
    pub lectures: Vec<DiscoveredCs50LectureDto>,
    pub message: String,
}

#[cfg(windows)]
mod win_https_cs50 {
    use std::ffi::c_void;
    use std::ptr;

    type HINTERNET = *mut c_void;
    const WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY: u32 = 4;
    const WINHTTP_FLAG_SECURE: u32 = 0x0080_0000;
    const WINHTTP_QUERY_STATUS_CODE: u32 = 19;
    const WINHTTP_QUERY_FLAG_NUMBER: u32 = 0x2000_0000;
    const INTERNET_DEFAULT_HTTPS_PORT: u16 = 443;

    #[link(name = "winhttp")]
    extern "system" {
        fn WinHttpOpen(
            pszAgentW: *const u16,
            dwAccessType: u32,
            pszProxyW: *const u16,
            pszProxyBypassW: *const u16,
            dwFlags: u32,
        ) -> HINTERNET;
        fn WinHttpSetTimeouts(hSession: HINTERNET, resolve: i32, connect: i32, send: i32, receive: i32) -> i32;
        fn WinHttpSetOption(hInternet: HINTERNET, option: u32, buffer: *mut c_void, length: u32) -> i32;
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
        fn WinHttpQueryDataAvailable(hRequest: HINTERNET, lpdwNumberOfBytesAvailable: *mut u32) -> i32;
        fn WinHttpReadData(
            hRequest: HINTERNET,
            lpBuffer: *mut c_void,
            dwNumberOfBytesToRead: u32,
            lpdwNumberOfBytesRead: *mut u32,
        ) -> i32;
        fn WinHttpCloseHandle(hInternet: HINTERNET) -> i32;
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

    pub fn https_get_text(host: &str, path_and_query: &str) -> Result<(u32, String), String> {
        let tutor = matches!((host, path_and_query),
            ("cs50.harvard.edu", "/ai/notes/0/") |
            ("cs50.harvard.edu", "/x/syllabus/") |
            ("cs50.harvard.edu", "/x/notes/0/") |
            ("cs50.harvard.edu", "/x/notes/1/") |
            ("cs50.harvard.edu", "/x/notes/2/") |
            ("cs50.harvard.edu", "/x/notes/3/") |
            ("cs50.harvard.edu", "/x/notes/4/") |
            ("cs50.harvard.edu", "/x/notes/5/") |
            ("cs50.harvard.edu", "/x/notes/6/") |
            ("cs50.harvard.edu", "/x/notes/7/") |
            ("cs50.harvard.edu", "/x/notes/8/") |
            ("cs50.harvard.edu", "/x/notes/9/") |
            ("developer.mozilla.org", "/en-US/docs/Learn_web_development/Core/Structuring_content/Basic_HTML_syntax") |
            ("cs50.harvard.edu", "/ai/notes/1/") |
            ("cs50.harvard.edu", "/ai/notes/2/") |
            ("cs50.harvard.edu", "/ai/notes/3/") |
            ("cs50.harvard.edu", "/ai/notes/6/") |
            ("docs.python.org", "/3/tutorial/classes.html") |
            ("docs.python.org", "/3/tutorial/controlflow.html") |
            ("docs.python.org", "/3/tutorial/modules.html") |
            ("cs50.harvard.edu", "/ai/notes/4/") |
            ("cs50.harvard.edu", "/ai/notes/5/") |
            ("cs50.harvard.edu", "/cybersecurity/notes/0/") |
            ("docs.python.org", "/3/tutorial/datastructures.html") |
            ("developer.mozilla.org", "/en-US/docs/Learn_web_development/Core"));
        if !tutor && host != "cs50.harvard.edu" && host != "cdn.cs50.net" {
            return Err("Blocked HTTPS host outside official CS50 allowlist.".to_string());
        }

        let agent_w = wide("ME-Desktop-CS50-Fetcher/0.3");
        let host_w = wide(host);
        let verb_w = wide("GET");
        let path_w = wide(path_and_query);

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
            return Err("WinHttpOpen failed initializing CS50 request.".to_string());
        }
        if tutor && unsafe { WinHttpSetTimeouts(session.0, 5000, 5000, 5000, 5000) } == 0 {
            return Err("Could not establish bounded reference request.".into());
        }
        let connect = HandleGuard(unsafe {
            WinHttpConnect(session.0, host_w.as_ptr(), INTERNET_DEFAULT_HTTPS_PORT, 0)
        });
        if connect.0.is_null() {
            return Err("WinHttpConnect failed connecting to CS50 server.".to_string());
        }
        let request = HandleGuard(unsafe {
            WinHttpOpenRequest(
                connect.0,
                verb_w.as_ptr(),
                path_w.as_ptr(),
                ptr::null(),
                ptr::null(),
                ptr::null(),
                WINHTTP_FLAG_SECURE,
            )
        });
        if request.0.is_null() {
            return Err("WinHttpOpenRequest failed for CS50 resource.".to_string());
        }
        if tutor {
            // WINHTTP_OPTION_REDIRECT_POLICY = 88; NEVER = 0. Do not follow
            // a reference to any other host or URL.
            let mut policy: u32 = 0;
            if unsafe { WinHttpSetOption(request.0, 88, (&mut policy as *mut u32).cast::<c_void>(), 4) } == 0 {
                return Err("Could not enforce reference redirect policy.".into());
            }
        }
        if unsafe { WinHttpSendRequest(request.0, ptr::null(), 0, ptr::null_mut(), 0, 0, 0) } == 0 {
            return Err("Network request failed fetching official CS50 resource.".to_string());
        }
        if unsafe { WinHttpReceiveResponse(request.0, ptr::null_mut()) } == 0 {
            return Err("No HTTPS response received from CS50 host.".to_string());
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

        if tutor && status_code != 200 { return Err(format!("Reference returned HTTP {status_code}.")); }
        let mut body = Vec::<u8>::new();
        let started = std::time::Instant::now();
        loop {
            if tutor && started.elapsed() > std::time::Duration::from_secs(12) { return Err("Reference response exceeded time budget.".into()); }
            let mut avail: u32 = 0;
            let q_ok = unsafe { WinHttpQueryDataAvailable(request.0, &mut avail) };
            if q_ok == 0 || avail == 0 {
                break;
            }
            if body.len() + avail as usize > if tutor { 2 * 1024 * 1024 } else { 8 * 1024 * 1024 } {
                return Err("CS50 resource exceeded 8MB safety limit.".to_string());
            }
            let chunk_len = avail.min(65536);
            let mut chunk = vec![0u8; chunk_len as usize];
            let mut downloaded: u32 = 0;
            let r_ok = unsafe {
                WinHttpReadData(
                    request.0,
                    chunk.as_mut_ptr().cast::<c_void>(),
                    chunk_len,
                    &mut downloaded,
                )
            };
            if r_ok == 0 || downloaded == 0 {
                break;
            }
            body.extend_from_slice(&chunk[..downloaded as usize]);
        }

        let text = String::from_utf8_lossy(&body).to_string();
        Ok((status_code, text))
    }
}

#[cfg(not(windows))]
mod win_https_cs50 {
    pub fn https_get_text(_host: &str, _path_and_query: &str) -> Result<(u32, String), String> {
        Err("CS50 WinHTTP fetcher is built for Windows targets.".to_string())
    }
}

struct Cs50Spec {
    week: u32,
    title: &'static str,
    path_prefix: &'static str,
    est_dur_sec: u64,
}

const CS50AI_CURRICULUM: &[Cs50Spec] = &[
    Cs50Spec { week: 0, title: "Week 0 — Search", path_prefix: "/ai/2020/spring/lectures/0/lang/en/lecture0", est_dur_sec: 7080 },
    Cs50Spec { week: 1, title: "Week 1 — Knowledge", path_prefix: "/ai/2020/spring/lectures/1/lang/en/lecture1", est_dur_sec: 6420 },
    Cs50Spec { week: 2, title: "Week 2 — Uncertainty", path_prefix: "/ai/2020/spring/lectures/2/lang/en/lecture2", est_dur_sec: 6180 },
    Cs50Spec { week: 3, title: "Week 3 — Optimization", path_prefix: "/ai/2020/spring/lectures/3/lang/en/lecture3", est_dur_sec: 5820 },
    Cs50Spec { week: 4, title: "Week 4 — Learning", path_prefix: "/ai/2020/spring/lectures/4/lang/en/lecture4", est_dur_sec: 6480 },
    Cs50Spec { week: 5, title: "Week 5 — Neural Networks", path_prefix: "/ai/2020/spring/lectures/5/lang/en/lecture5", est_dur_sec: 6000 },
    Cs50Spec { week: 6, title: "Week 6 — Language", path_prefix: "/ai/2020/spring/lectures/6/lang/en/lecture6", est_dur_sec: 4702 },
];

const CS50X_CURRICULUM: &[Cs50Spec] = &[
    Cs50Spec { week: 0, title: "Week 0 — Scratch", path_prefix: "/2025/fall/lectures/0/lang/en/lecture0", est_dur_sec: 6900 },
    Cs50Spec { week: 1, title: "Week 1 — C", path_prefix: "/2025/fall/lectures/1/lang/en/lecture1", est_dur_sec: 7500 },
    Cs50Spec { week: 2, title: "Week 2 — Arrays", path_prefix: "/2025/fall/lectures/2/lang/en/lecture2", est_dur_sec: 7200 },
    Cs50Spec { week: 3, title: "Week 3 — Algorithms", path_prefix: "/2025/fall/lectures/3/lang/en/lecture3", est_dur_sec: 7200 },
    Cs50Spec { week: 4, title: "Week 4 — Memory", path_prefix: "/2025/fall/lectures/4/lang/en/lecture4", est_dur_sec: 7200 },
    Cs50Spec { week: 5, title: "Week 5 — Data Structures", path_prefix: "/2025/fall/lectures/5/lang/en/lecture5", est_dur_sec: 7200 },
    Cs50Spec { week: 6, title: "Week 6 — Python", path_prefix: "/2025/fall/lectures/6/lang/en/lecture6", est_dur_sec: 7200 },
    Cs50Spec { week: 7, title: "Week 7 — SQL", path_prefix: "/2025/fall/lectures/7/lang/en/lecture7", est_dur_sec: 7200 },
    Cs50Spec { week: 8, title: "Week 8 — HTML, CSS, JavaScript", path_prefix: "/2025/fall/lectures/8/lang/en/lecture8", est_dur_sec: 7500 },
    Cs50Spec { week: 9, title: "Week 9 — Flask", path_prefix: "/2025/fall/lectures/9/lang/en/lecture9", est_dur_sec: 7500 },
    Cs50Spec { week: 10, title: "Week 10 — Cybersecurity / The End", path_prefix: "/2025/fall/lectures/10/lang/en/lecture10", est_dur_sec: 6600 },
];

pub fn discover_official_cs50_resources(
    store: &LearningStore,
    course_id: &str,
    track_hint: Option<&str>,
    now_utc: &str,
) -> Result<Cs50DiscoveryResult, String> {
    let agg = store.get_course_aggregate(course_id, None)?;
    let lower_title = agg.title.to_ascii_lowercase();
    let track = match track_hint {
        Some("cs50ai") => "cs50ai",
        Some("cs50x") => "cs50x",
        _ if lower_title.contains("artificial intelligence") || lower_title.contains("cs50ai") || agg.source_url.contains("5NgNicANyqM") => "cs50ai",
        _ => "cs50x",
    };

    let (track_label, specs) = if track == "cs50ai" {
        ("CS50's Introduction to Artificial Intelligence with Python", CS50AI_CURRICULUM)
    } else {
        ("CS50's Introduction to Computer Science", CS50X_CURRICULUM)
    };

    let is_compilation = agg.videos.len() == 1 && agg.total_duration_sec > 18000;
    let total_video_sec = agg.videos.first().map(|v| v.duration_sec).unwrap_or(agg.total_duration_sec);

    let conn = store.open_conn()?;
    let mut existing_keys: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT lecture_key, verified_status FROM compilation_transcript_mappings WHERE course_id = ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![course_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for r in rows {
            if let Ok((k, st)) = r {
                existing_keys.insert(k, st);
            }
        }
    }

    let mut lectures = Vec::new();
    let mut running_offset = 0u64;

    for spec in specs {
        let lecture_key = format!("{track}_week_{}", spec.week);
        let srt_url = format!("https://cdn.cs50.net{}.srt", spec.path_prefix);
        let txt_url = format!("https://cdn.cs50.net{}.txt", spec.path_prefix);
        let notes_url = if track == "cs50ai" {
            format!("https://cs50.harvard.edu/ai/notes/{}/", spec.week)
        } else {
            format!("https://cs50.harvard.edu/x/notes/{}/", spec.week)
        };

        let start_sec = running_offset.min(total_video_sec.saturating_sub(60));
        let end_sec = (start_sec + spec.est_dur_sec).min(total_video_sec);
        running_offset = end_sec;

        let verified_mapping_status = existing_keys
            .get(&lecture_key)
            .cloned()
            .unwrap_or_else(|| if spec.week == 0 { "verified".to_string() } else { "unverified_manual".to_string() });

        let already_imported = existing_keys.contains_key(&lecture_key);

        let _ = conn.execute(
            "INSERT OR REPLACE INTO course_material_resources (id, course_id, provider_kind, resource_url, label, availability_status, metadata_json, verified_at_utc)
             VALUES (?1, ?2, 'cs50_official', ?3, ?4, ?5, ?6, ?7)",
            params![
                format!("mat_{course_id}_{lecture_key}"),
                course_id,
                srt_url,
                spec.title,
                if already_imported { "imported" } else { "available" },
                serde_json::json!({
                    "track": track,
                    "week": spec.week,
                    "notesUrl": notes_url,
                    "suggestedStartSec": start_sec,
                    "suggestedEndSec": end_sec
                })
                .to_string(),
                now_utc
            ],
        );

        lectures.push(DiscoveredCs50LectureDto {
            week_number: spec.week,
            lecture_key,
            title: spec.title.to_string(),
            srt_url,
            txt_url,
            notes_url,
            estimated_duration_sec: spec.est_dur_sec,
            suggested_compilation_start_sec: start_sec,
            suggested_compilation_end_sec: end_sec,
            already_imported,
            verified_mapping_status,
        });
    }

    Ok(Cs50DiscoveryResult {
        course_id: course_id.to_string(),
        track: track.to_string(),
        track_label: track_label.to_string(),
        is_compilation_course: is_compilation,
        lectures,
        message: format!(
            "Discovered {} official {} English lecture subtitle tracks.",
            specs.len(),
            track.to_ascii_uppercase()
        ),
    })
}

pub fn import_cs50_lecture_srt_with_mapping(
    store: &LearningStore,
    course_id: &str,
    source_video_id: &str,
    video_id: &str,
    lecture_key: &str,
    lecture_title: &str,
    srt_url: &str,
    compilation_start_sec: u64,
    compilation_end_sec: u64,
    verified_status: &str,
    now_utc: &str,
) -> Result<TranscriptSourceDto, String> {
    let valid_status = match verified_status {
        "verified" | "unverified_manual" | "mismatch_excluded" => verified_status,
        _ => return Err("Unknown compilation mapping verification status.".to_string()),
    };
    if compilation_end_sec <= compilation_start_sec {
        return Err("Invalid compilation mapping time window.".to_string());
    }
    let trimmed_url = srt_url.trim();
    if !trimmed_url.starts_with("https://cdn.cs50.net/") {
        return Err("Only pinned official https://cdn.cs50.net/ SRT URLs are permitted.".to_string());
    }
    let path_and_query = &trimmed_url["https://cdn.cs50.net".len()..];
    let (status, body) = win_https_cs50::https_get_text("cdn.cs50.net", path_and_query)?;
    if !(200..300).contains(&status) {
        return Err(format!("Official CS50 CDN returned HTTP {status} for {lecture_title}."));
    }

    let raw_cues = parse_srt_cues(&body);
    if raw_cues.is_empty() {
        return Err("Downloaded CS50 SRT contained no parseable timestamped captions.".to_string());
    }

    let source_id = format!("ts_cs50_{course_id}_{lecture_key}");
    let offset = compilation_start_sec;
    let bound_end = compilation_end_sec;

    let entries: Vec<TranscriptEntryDto> = raw_cues
        .into_iter()
        .enumerate()
        .filter_map(|(idx, (raw_s, raw_e, text))| {
            let mapped_s = offset.saturating_add(raw_s);
            let mapped_e = offset.saturating_add(raw_e).max(mapped_s + 1);
            if mapped_s >= bound_end || mapped_e > bound_end {
                return None;
            }
            Some(TranscriptEntryDto {
                id: format!("{source_id}_e_{idx}"),
                course_id: course_id.to_string(),
                source_id: source_id.clone(),
                source_video_id: source_video_id.to_string(),
                video_id: video_id.to_string(),
                order_index: idx as u32,
                start_sec: mapped_s,
                end_sec: mapped_e.min(bound_end),
                text,
                sanitized: true,
            })
        })
        .collect();

    if entries.is_empty() {
        return Err("No transcript cues fell inside the mapped compilation time window.".to_string());
    }

    let covered_sec = entries
        .last()
        .map(|e| e.end_sec.saturating_sub(entries[0].start_sec))
        .unwrap_or(0);

    let saved = store.save_course_transcript_bundle(SaveTranscriptBundleInput {
        source: TranscriptSourceDto {
            id: source_id.clone(),
            course_id: course_id.to_string(),
            source_kind: "srt_import".to_string(),
            language_code: "en".to_string(),
            label: format!("Official CS50 — {lecture_title}"),
            entry_count: entries.len() as u32,
            covered_sec,
            attribution_note: Some("Fetched directly from official Harvard CS50 CDN.".to_string()),
            created_at_utc: now_utc.to_string(),
        },
        entries,
    })?;

    let conn = store.open_conn()?;
    conn.execute(
        "INSERT OR REPLACE INTO compilation_transcript_mappings (
            id, course_id, source_video_id, lecture_key, lecture_title, transcript_id,
            compilation_start_sec, compilation_end_sec, transcript_relative_offset_sec,
            verified_status, mapping_version, created_at_utc
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'cs50-v1', ?11)",
        params![
            format!("cmap_{course_id}_{lecture_key}"),
            course_id,
            source_video_id,
            lecture_key,
            lecture_title,
            source_id,
            compilation_start_sec as i64,
            bound_end as i64,
            offset as i64,
            valid_status,
            now_utc
        ],
    )
    .map_err(|e| format!("Failed saving compilation transcript mapping: {e}"))?;

    let _ = conn.execute(
        "UPDATE course_material_resources SET availability_status = 'imported', verified_at_utc = ?1 WHERE course_id = ?2 AND provider_kind = 'cs50_official' AND resource_url = ?3",
        params![now_utc, course_id, trimmed_url],
    );

    Ok(saved)
}

fn parse_srt_cues(raw: &str) -> Vec<(u64, u64, String)> {
    let normalized = raw.replace("\r\n", "\n");
    let mut out = Vec::new();
    for block in normalized.split("\n\n") {
        let lines: Vec<&str> = block.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
        if lines.is_empty() {
            continue;
        }
        let Some((ts_idx, ts_line)) = lines.iter().enumerate().find(|(_, l)| l.contains("-->")) else {
            continue;
        };
        let parts: Vec<&str> = ts_line.split("-->").collect();
        if parts.len() != 2 {
            continue;
        }
        let Some(s_sec) = parse_srt_ts(parts[0]) else {
            continue;
        };
        let Some(e_sec) = parse_srt_ts(parts[1]) else {
            continue;
        };
        let raw_text = lines[ts_idx + 1..].join(" ");
        let clean = strip_tags_and_controls(&raw_text);
        if !clean.is_empty() {
            out.push((s_sec, e_sec.max(s_sec + 1), clean));
        }
    }
    out
}

fn parse_srt_ts(raw: &str) -> Option<u64> {
    let token = raw.trim().split_whitespace().next()?;
    let main = token.split([',', '.']).next()?;
    let nums: Vec<u64> = main.split(':').filter_map(|p| p.parse::<u64>().ok()).collect();
    match nums.as_slice() {
        [h, m, s] => Some(h * 3600 + m * 60 + s),
        [m, s] => Some(m * 60 + s),
        _ => None,
    }
}

fn strip_tags_and_controls(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for c in s.chars() {
        match c {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag && (!c.is_control() || c == ' ') => out.push(c),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

// Public tutor sources are fixed, never supplied as arbitrary URLs by the UI.
pub fn fetch_teaching_reference(source_id: &str) -> Result<String,String> {
    let (host,path)=match source_id {
        "cs50-search" => ("cs50.harvard.edu","/ai/notes/0/"),
        "cs50x-syllabus" => ("cs50.harvard.edu","/x/syllabus/"),
        "cs50x-notes-0" => ("cs50.harvard.edu","/x/notes/0/"),
        "cs50x-notes-1" => ("cs50.harvard.edu","/x/notes/1/"),
        "cs50x-notes-2" => ("cs50.harvard.edu","/x/notes/2/"),
        "cs50x-notes-3" => ("cs50.harvard.edu","/x/notes/3/"),
        "cs50x-notes-4" => ("cs50.harvard.edu","/x/notes/4/"),
        "cs50x-notes-5" => ("cs50.harvard.edu","/x/notes/5/"),
        "cs50x-notes-6" => ("cs50.harvard.edu","/x/notes/6/"),
        "cs50x-notes-7" => ("cs50.harvard.edu","/x/notes/7/"),
        "cs50x-notes-8" => ("cs50.harvard.edu","/x/notes/8/"),
        "cs50x-notes-9" => ("cs50.harvard.edu","/x/notes/9/"),
        "mdn-html" => ("developer.mozilla.org","/en-US/docs/Learn_web_development/Core/Structuring_content/Basic_HTML_syntax"),
        "cs50-knowledge" => ("cs50.harvard.edu","/ai/notes/1/"),
        "cs50-uncertainty" => ("cs50.harvard.edu","/ai/notes/2/"),
        "cs50-optimization" => ("cs50.harvard.edu","/ai/notes/3/"),
        "cs50-language" => ("cs50.harvard.edu","/ai/notes/6/"),
        "python-classes" => ("docs.python.org","/3/tutorial/classes.html"),
        "python-flow" => ("docs.python.org","/3/tutorial/controlflow.html"),
        "python-modules" => ("docs.python.org","/3/tutorial/modules.html"),
        "cs50-learning" => ("cs50.harvard.edu","/ai/notes/4/"),
        "cs50-neural" => ("cs50.harvard.edu","/ai/notes/5/"),
        "cs50-accounts" => ("cs50.harvard.edu","/cybersecurity/notes/0/"),
        "python-data" => ("docs.python.org","/3/tutorial/datastructures.html"),
        "mdn-core" => ("developer.mozilla.org","/en-US/docs/Learn_web_development/Core"),
        _ => return Err("Unknown teaching reference.".into()),
    };
    let (status,body)=win_https_cs50::https_get_text(host,path)?;
    if status!=200 || body.trim().is_empty(){return Err("Reference unavailable.".into());}
    Ok(body)
}
#[cfg(test)]
mod tutor_reference_tests {
    #[test]
    fn rejects_unknown_source() { assert!(super::fetch_teaching_reference("https://127.0.0.1/").is_err()); }
}
