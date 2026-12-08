use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceVideoDescriptorDto {
    pub id: String,
    pub order_index: u32,
    pub video_id: String,
    pub title: String,
    pub channel_name: Option<String>,
    pub duration_sec: u64,
    pub thumbnail_url: Option<String>,
    pub availability: String,
    pub duration_source: String,
    pub is_live_or_unbounded: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeMetadataResponse {
    pub provider: String,
    pub source_kind: String,
    pub normalized_source_key: String,
    pub canonical_url: String,
    pub title: String,
    pub channel_name: String,
    pub thumbnail_url: Option<String>,
    pub videos: Vec<SourceVideoDescriptorDto>,
    pub total_duration_sec: u64,
    pub missing_duration_videos_count: u32,
    pub unavailable_videos_count: u32,
    pub api_key_configured: bool,
    pub requires_player_verification: bool,
    pub requires_manual_fallback: bool,
    pub warning_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeyTestResult {
    pub ok: bool,
    pub status_code: u32,
    pub message: String,
}

fn is_valid_id(val: &str, min_len: usize, max_len: usize) -> bool {
    let len = val.len();
    len >= min_len
        && len <= max_len
        && val
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn sanitize_text(raw: &str, max_len: usize) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_control() || *c == ' ')
        .take(max_len)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "Untitled".to_string()
    } else {
        trimmed.to_string()
    }
}

fn sanitize_thumbnail_url(raw: Option<&str>) -> Option<String> {
    let url = raw?.trim();
    if url.starts_with("https://i.ytimg.com/")
        || url.starts_with("https://i9.ytimg.com/")
        || url.starts_with("https://img.youtube.com/")
    {
        Some(url.to_string())
    } else {
        None
    }
}

/// Parses ISO 8601 duration strings such as `PT1H23M45S`, `PT15M`, `PT45S`, `P1DT2H`.
pub fn parse_iso8601_duration_sec(iso: &str) -> u64 {
    let s = iso.trim();
    if !s.starts_with('P') {
        return 0;
    }
    let mut days: u64 = 0;
    let mut hours: u64 = 0;
    let mut mins: u64 = 0;
    let mut secs: u64 = 0;
    let mut in_time = false;
    let mut num_buf = String::new();

    for ch in s.chars().skip(1) {
        if ch == 'T' {
            in_time = true;
            num_buf.clear();
            continue;
        }
        if ch.is_ascii_digit() {
            num_buf.push(ch);
            continue;
        }
        let val = num_buf.parse::<u64>().unwrap_or(0);
        num_buf.clear();
        match (in_time, ch) {
            (false, 'D') => days = val,
            (true, 'H') => hours = val,
            (true, 'M') => mins = val,
            (true, 'S') => secs = val,
            _ => {}
        }
    }

    days * 86400 + hours * 3600 + mins * 60 + secs
}

#[cfg(windows)]
mod win_https {
    use std::ffi::c_void;
    use std::ptr;

    type HINTERNET = *mut c_void;

    const WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY: u32 = 4;
    const INTERNET_DEFAULT_HTTPS_PORT: u16 = 443;
    const WINHTTP_FLAG_SECURE: u32 = 0x0080_0000;
    const WINHTTP_QUERY_STATUS_CODE: u32 = 19;
    const WINHTTP_QUERY_FLAG_NUMBER: u32 = 0x2000_0000;

    extern "system" {
        fn WinHttpOpen(
            pszAgentW: *const u16,
            dwAccessType: u32,
            pszProxyW: *const u16,
            pszProxyBypassW: *const u16,
            dwFlags: u32,
        ) -> HINTERNET;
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

    /// Strict HTTPS GET pinned to allowlisted YouTube hosts via Windows native TLS stack.
    pub fn https_get_json(host: &str, path_and_query: &str) -> Result<(u32, String), String> {
        if host != "www.youtube.com" && host != "www.googleapis.com" {
            return Err("Blocked HTTPS host outside YouTube allowlist.".to_string());
        }

        let agent_w = wide("ME-Desktop-Learning/0.3");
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
            return Err("WinHttpOpen failed initializing HTTPS session.".to_string());
        }

        let connect = HandleGuard(unsafe {
            WinHttpConnect(session.0, host_w.as_ptr(), INTERNET_DEFAULT_HTTPS_PORT, 0)
        });
        if connect.0.is_null() {
            return Err("WinHttpConnect failed connecting to host.".to_string());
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
            return Err("WinHttpOpenRequest failed.".to_string());
        }

        let sent = unsafe {
            WinHttpSendRequest(request.0, ptr::null(), 0, ptr::null_mut(), 0, 0, 0)
        };
        if sent == 0 {
            return Err("Network request failed (offline or TLS connection refused).".to_string());
        }

        let received = unsafe { WinHttpReceiveResponse(request.0, ptr::null_mut()) };
        if received == 0 {
            return Err("No HTTPS response received from YouTube.".to_string());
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

        let mut body = Vec::<u8>::new();
        loop {
            let mut avail: u32 = 0;
            let q_ok = unsafe { WinHttpQueryDataAvailable(request.0, &mut avail) };
            if q_ok == 0 || avail == 0 {
                break;
            }
            if body.len() + avail as usize > 4 * 1024 * 1024 {
                return Err("HTTPS response exceeded 4MB safety limit.".to_string());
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

        let text = String::from_utf8(body)
            .map_err(|_| "Response body was not valid UTF-8 JSON.".to_string())?;
        Ok((status_code, text))
    }
}

#[cfg(not(windows))]
mod win_https {
    pub fn https_get_json(_host: &str, _path_and_query: &str) -> Result<(u32, String), String> {
        Err("WinHTTP HTTPS client only built on Windows targets.".to_string())
    }
}

fn fetch_oembed_video(video_id: &str) -> Result<(String, String, Option<String>), String> {
    let path = format!(
        "/oembed?url=https://www.youtube.com/watch?v={video_id}&format=json"
    );
    let (status, body) = win_https::https_get_json("www.youtube.com", &path)?;
    if status != 200 {
        return Err(format!("YouTube oEmbed returned HTTP {status} (video may be private or removed)."));
    }
    let val: Value = serde_json::from_str(&body)
        .map_err(|_| "YouTube oEmbed returned invalid JSON.".to_string())?;
    let title = sanitize_text(val["title"].as_str().unwrap_or("YouTube Video"), 180);
    let channel = sanitize_text(val["author_name"].as_str().unwrap_or("YouTube Channel"), 120);
    let thumb = sanitize_thumbnail_url(val["thumbnail_url"].as_str());
    Ok((title, channel, thumb))
}

fn fetch_data_api_video(video_id: &str, api_key: &str) -> Result<SourceVideoDescriptorDto, String> {
    let path = format!(
        "/youtube/v3/videos?part=snippet,contentDetails,status&id={video_id}&key={api_key}"
    );
    let (status, body) = win_https::https_get_json("www.googleapis.com", &path)?;
    if status != 200 {
        return Err(format!("YouTube Data API v3 rejected request with HTTP {status}. Verify API key quota & permissions."));
    }
    let val: Value = serde_json::from_str(&body)
        .map_err(|_| "YouTube Data API v3 returned unreadable JSON.".to_string())?;
    let item = val["items"]
        .as_array()
        .and_then(|arr| arr.first())
        .ok_or_else(|| "Video not found via YouTube Data API v3 (deleted or private).".to_string())?;

    let snippet = &item["snippet"];
    let title = sanitize_text(snippet["title"].as_str().unwrap_or("YouTube Video"), 180);
    let channel = sanitize_text(snippet["channelTitle"].as_str().unwrap_or("YouTube Channel"), 120);
    let thumb = sanitize_thumbnail_url(
        snippet["thumbnails"]["high"]["url"]
            .as_str()
            .or_else(|| snippet["thumbnails"]["default"]["url"].as_str()),
    );
    let dur_iso = item["contentDetails"]["duration"].as_str().unwrap_or("PT0S");
    let duration_sec = parse_iso8601_duration_sec(dur_iso);
    let broadcast = snippet["liveBroadcastContent"].as_str().unwrap_or("none");
    let is_live = broadcast == "live" || broadcast == "upcoming" || (duration_sec == 0 && dur_iso == "P0D");
    let embeddable = item["status"]["embeddable"].as_bool().unwrap_or(true);
    let privacy = item["status"]["privacyStatus"].as_str().unwrap_or("public");
    let availability = if privacy == "private" {
        "private".to_string()
    } else if !embeddable {
        "unavailable".to_string()
    } else {
        "available".to_string()
    };

    Ok(SourceVideoDescriptorDto {
        id: format!("sv_{video_id}_0"),
        order_index: 0,
        video_id: video_id.to_string(),
        title,
        channel_name: Some(channel),
        duration_sec,
        thumbnail_url: thumb,
        availability,
        duration_source: "youtube_data_api_v3".to_string(),
        is_live_or_unbounded: is_live,
    })
}

fn fetch_data_api_playlist(playlist_id: &str, api_key: &str) -> Result<YouTubeMetadataResponse, String> {
    let pl_path = format!(
        "/youtube/v3/playlists?part=snippet&id={playlist_id}&key={api_key}"
    );
    let (status, body) = win_https::https_get_json("www.googleapis.com", &pl_path)?;
    if status != 200 {
        return Err(format!("YouTube Data API v3 playlists endpoint returned HTTP {status}."));
    }
    let pl_val: Value = serde_json::from_str(&body)
        .map_err(|_| "Invalid playlist JSON from YouTube Data API.".to_string())?;
    let pl_item = pl_val["items"]
        .as_array()
        .and_then(|arr| arr.first())
        .ok_or_else(|| "Playlist not found or private on YouTube.".to_string())?;
    let pl_title = sanitize_text(pl_item["snippet"]["title"].as_str().unwrap_or("YouTube Playlist"), 180);
    let pl_channel = sanitize_text(
        pl_item["snippet"]["channelTitle"].as_str().unwrap_or("YouTube Channel"),
        120,
    );
    let pl_thumb = sanitize_thumbnail_url(
        pl_item["snippet"]["thumbnails"]["high"]["url"]
            .as_str()
            .or_else(|| pl_item["snippet"]["thumbnails"]["default"]["url"].as_str()),
    );

    let mut raw_ids: Vec<(String, String)> = Vec::new();
    let mut page_token: Option<String> = None;
    for _page in 0..4 {
        let mut items_path = format!(
            "/youtube/v3/playlistItems?part=snippet,status&maxResults=50&playlistId={playlist_id}&key={api_key}"
        );
        if let Some(tok) = &page_token {
            items_path.push_str("&pageToken=");
            items_path.push_str(tok);
        }
        let (st, items_body) = win_https::https_get_json("www.googleapis.com", &items_path)?;
        if st != 200 {
            return Err(format!("YouTube Data API v3 playlistItems returned HTTP {st}."));
        }
        let iv: Value = serde_json::from_str(&items_body)
            .map_err(|_| "Invalid playlistItems JSON.".to_string())?;
        if let Some(arr) = iv["items"].as_array() {
            for entry in arr {
                let vid = entry["snippet"]["resourceId"]["videoId"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                let item_title = sanitize_text(
                    entry["snippet"]["title"].as_str().unwrap_or("Playlist Video"),
                    180,
                );
                if is_valid_id(&vid, 11, 11) {
                    raw_ids.push((vid, item_title));
                }
            }
        }
        page_token = iv["nextPageToken"]
            .as_str()
            .filter(|t| t.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
            .map(|t| t.to_string());
        if page_token.is_none() {
            break;
        }
    }

    if raw_ids.is_empty() {
        return Err("Playlist has no readable videos.".to_string());
    }

    let mut videos: Vec<SourceVideoDescriptorDto> = Vec::with_capacity(raw_ids.len());
    let mut unavailable_count = 0u32;
    let mut missing_dur_count = 0u32;
    let mut total_dur = 0u64;

    for (chunk_idx, chunk) in raw_ids.chunks(50).enumerate() {
        let joined_ids: String = chunk
            .iter()
            .map(|(v, _)| v.as_str())
            .collect::<Vec<_>>()
            .join(",");
        let v_path = format!(
            "/youtube/v3/videos?part=snippet,contentDetails,status&id={joined_ids}&key={api_key}"
        );
        let (vst, vbody) = win_https::https_get_json("www.googleapis.com", &v_path)?;
        if vst != 200 {
            return Err(format!("YouTube Data API v3 videos batch returned HTTP {vst}."));
        }
        let vv: Value = serde_json::from_str(&vbody)
            .map_err(|_| "Invalid videos batch JSON.".to_string())?;
        let mut by_id = std::collections::HashMap::<String, Value>::new();
        if let Some(arr) = vv["items"].as_array() {
            for item in arr {
                if let Some(id) = item["id"].as_str() {
                    by_id.insert(id.to_string(), item.clone());
                }
            }
        }

        for (offset, (vid, fallback_title)) in chunk.iter().enumerate() {
            let order_index = (chunk_idx * 50 + offset) as u32;
            if let Some(detail) = by_id.get(vid) {
                let dur_iso = detail["contentDetails"]["duration"].as_str().unwrap_or("PT0S");
                let dur_sec = parse_iso8601_duration_sec(dur_iso);
                let broadcast = detail["snippet"]["liveBroadcastContent"].as_str().unwrap_or("none");
                let is_live = broadcast == "live" || broadcast == "upcoming" || (dur_sec == 0 && dur_iso == "P0D");
                let title = sanitize_text(
                    detail["snippet"]["title"].as_str().unwrap_or(fallback_title),
                    180,
                );
                let ch = detail["snippet"]["channelTitle"]
                    .as_str()
                    .map(|c| sanitize_text(c, 120));
                let thumb = sanitize_thumbnail_url(detail["snippet"]["thumbnails"]["default"]["url"].as_str());
                let embeddable = detail["status"]["embeddable"].as_bool().unwrap_or(true);
                let privacy = detail["status"]["privacyStatus"].as_str().unwrap_or("public");
                let availability = if privacy == "private" {
                    unavailable_count += 1;
                    "private".to_string()
                } else if !embeddable {
                    unavailable_count += 1;
                    "unavailable".to_string()
                } else {
                    if dur_sec == 0 && !is_live {
                        missing_dur_count += 1;
                    }
                    total_dur += dur_sec;
                    "available".to_string()
                };
                videos.push(SourceVideoDescriptorDto {
                    id: format!("sv_{vid}_{order_index}"),
                    order_index,
                    video_id: vid.clone(),
                    title,
                    channel_name: ch,
                    duration_sec: dur_sec,
                    thumbnail_url: thumb,
                    availability,
                    duration_source: "youtube_data_api_v3".to_string(),
                    is_live_or_unbounded: is_live,
                });
            } else {
                unavailable_count += 1;
                videos.push(SourceVideoDescriptorDto {
                    id: format!("sv_{vid}_{order_index}"),
                    order_index,
                    video_id: vid.clone(),
                    title: fallback_title.clone(),
                    channel_name: None,
                    duration_sec: 0,
                    thumbnail_url: None,
                    availability: "unavailable".to_string(),
                    duration_source: "youtube_data_api_v3".to_string(),
                    is_live_or_unbounded: false,
                });
            }
        }
    }

    Ok(YouTubeMetadataResponse {
        provider: "youtube_data_api_v3".to_string(),
        source_kind: "youtube_playlist".to_string(),
        normalized_source_key: format!("yt:playlist:{playlist_id}"),
        canonical_url: format!("https://www.youtube.com/playlist?list={playlist_id}"),
        title: pl_title,
        channel_name: pl_channel,
        thumbnail_url: pl_thumb,
        videos,
        total_duration_sec: total_dur,
        missing_duration_videos_count: missing_dur_count,
        unavailable_videos_count: unavailable_count,
        api_key_configured: true,
        requires_player_verification: missing_dur_count > 0,
        requires_manual_fallback: false,
        warning_message: if unavailable_count > 0 {
            Some(format!("{unavailable_count} playlist item(s) are private or playback-restricted and excluded by default."))
        } else {
            None
        },
    })
}

pub fn resolve_youtube_metadata(
    video_id: Option<&str>,
    playlist_id: Option<&str>,
    api_key: Option<&str>,
) -> Result<YouTubeMetadataResponse, String> {
    if let Some(pid) = playlist_id {
        if !is_valid_id(pid, 10, 64) {
            return Err("Invalid playlist identifier.".to_string());
        }
        if let Some(key) = api_key {
            return fetch_data_api_playlist(pid, key);
        }

        // Honest unauthenticated playlist path: oEmbed if seed video exists, plus clear API key or manual import guidance.
        let mut videos = Vec::new();
        let mut title = "YouTube Playlist".to_string();
        let mut channel = "YouTube Creator".to_string();
        let mut thumb = None;

        if let Some(vid) = video_id.filter(|v| is_valid_id(v, 11, 11)) {
            if let Ok((t, c, th)) = fetch_oembed_video(vid) {
                title = format!("{t} (Playlist Seed)");
                channel = c.clone();
                thumb = th.clone();
                videos.push(SourceVideoDescriptorDto {
                    id: format!("sv_{vid}_0"),
                    order_index: 0,
                    video_id: vid.to_string(),
                    title: t,
                    channel_name: Some(c),
                    duration_sec: 0,
                    thumbnail_url: th,
                    availability: "available".to_string(),
                    duration_source: "youtube_oembed".to_string(),
                    is_live_or_unbounded: false,
                });
            }
        }

        let missing = videos.len() as u32;
        let has_seed = !videos.is_empty();
        return Ok(YouTubeMetadataResponse {
            provider: if !has_seed { "manual" } else { "youtube_oembed" }.to_string(),
            source_kind: "youtube_playlist".to_string(),
            normalized_source_key: format!("yt:playlist:{pid}"),
            canonical_url: format!("https://www.youtube.com/playlist?list={pid}"),
            title,
            channel_name: channel,
            thumbnail_url: thumb,
            videos,
            total_duration_sec: 0,
            missing_duration_videos_count: missing,
            unavailable_videos_count: 0,
            api_key_configured: false,
            requires_player_verification: has_seed,
            requires_manual_fallback: true,
            warning_message: Some(
                "Full multi-video playlist expansion requires a YouTube Data API key in Settings -> Learning, or you can import the selected video alone."
                    .to_string(),
            ),
        });
    }

    let vid = video_id
        .filter(|v| is_valid_id(v, 11, 11))
        .ok_or_else(|| "Expected a valid 11-character YouTube video ID.".to_string())?;

    if let Some(key) = api_key {
        let desc = fetch_data_api_video(vid, key)?;
        let missing = if desc.duration_sec == 0 && !desc.is_live_or_unbounded { 1 } else { 0 };
        let unavailable = if desc.availability == "available" { 0 } else { 1 };
        let warning = if desc.is_live_or_unbounded {
            Some("Live streams without a finite duration cannot be imported as fixed courses.".to_string())
        } else if unavailable > 0 {
            Some("Embedding is disabled for this video by the creator. It cannot play inline inside ME.".to_string())
        } else {
            None
        };
        return Ok(YouTubeMetadataResponse {
            provider: "youtube_data_api_v3".to_string(),
            source_kind: "youtube_video".to_string(),
            normalized_source_key: format!("yt:video:{vid}"),
            canonical_url: format!("https://www.youtube.com/watch?v={vid}"),
            title: desc.title.clone(),
            channel_name: desc.channel_name.clone().unwrap_or_else(|| "YouTube".to_string()),
            thumbnail_url: desc.thumbnail_url.clone(),
            total_duration_sec: desc.duration_sec,
            videos: vec![desc],
            missing_duration_videos_count: missing,
            unavailable_videos_count: unavailable,
            api_key_configured: true,
            requires_player_verification: missing > 0,
            requires_manual_fallback: false,
            warning_message: warning,
        });
    }

    let (title, channel, thumb) = fetch_oembed_video(vid)?;
    let desc = SourceVideoDescriptorDto {
        id: format!("sv_{vid}_0"),
        order_index: 0,
        video_id: vid.to_string(),
        title: title.clone(),
        channel_name: Some(channel.clone()),
        duration_sec: 0,
        thumbnail_url: thumb.clone(),
        availability: "available".to_string(),
        duration_source: "youtube_oembed".to_string(),
        is_live_or_unbounded: false,
    };

    Ok(YouTubeMetadataResponse {
        provider: "youtube_oembed".to_string(),
        source_kind: "youtube_video".to_string(),
        normalized_source_key: format!("yt:video:{vid}"),
        canonical_url: format!("https://www.youtube.com/watch?v={vid}"),
        title,
        channel_name: channel,
        thumbnail_url: thumb,
        videos: vec![desc],
        total_duration_sec: 0,
        missing_duration_videos_count: 1,
        unavailable_videos_count: 0,
        api_key_configured: false,
        requires_player_verification: true,
        requires_manual_fallback: false,
        warning_message: None,
    })
}

pub fn test_youtube_api_key(api_key: &str) -> Result<ApiKeyTestResult, String> {
    let trimmed = api_key.trim();
    if trimmed.len() < 20
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Ok(ApiKeyTestResult {
            ok: false,
            status_code: 400,
            message: "API key format looks invalid.".to_string(),
        });
    }
    let path = format!("/youtube/v3/videos?part=id&id=M7lc1UVf-VE&key={trimmed}");
    match win_https::https_get_json("www.googleapis.com", &path) {
        Ok((200, _)) => Ok(ApiKeyTestResult {
            ok: true,
            status_code: 200,
            message: "YouTube Data API connection verified cleanly.".to_string(),
        }),
        Ok((code, _)) => Ok(ApiKeyTestResult {
            ok: false,
            status_code: code,
            message: if code == 400 || code == 403 {
                "YouTube Data API rejected this key or its quota/restrictions.".to_string()
            } else {
                format!("YouTube Data API returned status {code}.")
            },
        }),
        Err(msg) => Ok(ApiKeyTestResult {
            ok: false,
            status_code: 0,
            message: msg,
        }),
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeCaptionTrackProbe {
    pub id: String,
    pub language: String,
    pub track_kind: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeCaptionProbeResult {
    pub video_id: String,
    pub tracks_listed_count: u32,
    pub tracks: Vec<YouTubeCaptionTrackProbe>,
    pub downloadable_via_api_key: bool,
    pub availability_status: String,
    pub explanation: String,
}

/// Checks official YouTube Data API v3 `captions.list` metadata when API key is configured.
/// Strictly documents YouTube policy: `captions.download` requires channel-owner OAuth; third-party
/// video caption files cannot be downloaded with an API key alone.
pub fn probe_youtube_captions_metadata(
    video_id: &str,
    api_key: Option<&str>,
) -> YouTubeCaptionProbeResult {
    let vid = video_id.trim();
    if !is_valid_id(vid, 11, 11) {
        return YouTubeCaptionProbeResult {
            video_id: vid.to_string(),
            tracks_listed_count: 0,
            tracks: vec![],
            downloadable_via_api_key: false,
            availability_status: "captions_unavailable_via_api".to_string(),
            explanation: "Invalid YouTube video ID.".to_string(),
        };
    }

    let Some(key) = api_key.map(str::trim).filter(|k| !k.is_empty()) else {
        return YouTubeCaptionProbeResult {
            video_id: vid.to_string(),
            tracks_listed_count: 0,
            tracks: vec![],
            downloadable_via_api_key: false,
            availability_status: "captions_unavailable_via_api".to_string(),
            explanation: "YouTube API key does not allow third-party caption downloads (official YouTube `captions.download` requires creator OAuth). Attach an .srt/.vtt file or paste a transcript instead.".to_string(),
        };
    };

    let path = format!("/youtube/v3/captions?part=snippet&videoId={vid}&key={key}");
    match win_https::https_get_json("www.googleapis.com", &path) {
        Ok((200, body_str)) => {
            let mut tracks = Vec::new();
            let parsed_body = serde_json::from_str::<Value>(&body_str).unwrap_or(Value::Null);
            if let Some(items) = parsed_body.get("items").and_then(|v| v.as_array()) {
                for item in items.iter().take(10) {
                    let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let snip = item.get("snippet");
                    let lang = snip.and_then(|s| s.get("language")).and_then(|v| v.as_str()).unwrap_or("unknown").to_string();
                    let kind = snip.and_then(|s| s.get("trackKind")).and_then(|v| v.as_str()).unwrap_or("standard").to_string();
                    let name = snip.and_then(|s| s.get("name")).and_then(|v| v.as_str()).unwrap_or("").to_string();
                    tracks.push(YouTubeCaptionTrackProbe {
                        id,
                        language: lang,
                        track_kind: kind,
                        name,
                    });
                }
            }
            YouTubeCaptionProbeResult {
                video_id: vid.to_string(),
                tracks_listed_count: tracks.len() as u32,
                tracks,
                downloadable_via_api_key: false,
                availability_status: "captions_unavailable_via_api".to_string(),
                explanation: "Caption tracks exist on YouTube, but official YouTube Data API v3 restricts `captions.download` strictly to the video owner via OAuth. Import an .srt/.vtt file, creator transcript, or detailed notes cleanly.".to_string(),
            }
        }
        Ok((code, _)) => YouTubeCaptionProbeResult {
            video_id: vid.to_string(),
            tracks_listed_count: 0,
            tracks: vec![],
            downloadable_via_api_key: false,
            availability_status: "captions_unavailable_via_api".to_string(),
            explanation: format!(
                "YouTube `captions.list` returned HTTP {code}. Downloading third-party captions requires creator authorization; import .srt/.vtt or creator notes instead."
            ),
        },
        Err(err) => YouTubeCaptionProbeResult {
            video_id: vid.to_string(),
            tracks_listed_count: 0,
            tracks: vec![],
            downloadable_via_api_key: false,
            availability_status: "captions_unavailable_via_api".to_string(),
            explanation: format!(
                "Unable to check caption tracks ({err}). You can still import an .srt/.vtt transcript or notes offline."
            ),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_iso8601_durations_cleanly() {
        assert_eq!(parse_iso8601_duration_sec("PT1H23M45S"), 5025);
        assert_eq!(parse_iso8601_duration_sec("PT45M"), 2700);
        assert_eq!(parse_iso8601_duration_sec("PT16M12S"), 972);
        assert_eq!(parse_iso8601_duration_sec("P1DT2H"), 93600);
        assert_eq!(parse_iso8601_duration_sec("INVALID"), 0);
    }
}
