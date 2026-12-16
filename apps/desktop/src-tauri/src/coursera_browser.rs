use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{
    webview::{PageLoadEvent, WebviewBuilder},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl,
};

use crate::coursera_store::{
    now_utc_iso, update_coursera_lesson_url, validate_and_normalize_coursera_url,
    CourseraCourseAggregateDto, UpdateCourseraLessonUrlInput,
};
use crate::learn_store::LearningStore;

pub const COURSERA_WEBVIEW_LABEL: &str = "coursera-player";
pub const COURSERA_PROFILE_ID: &str = "coursera_default";
pub const COURSERA_PROFILE_IDENTIFIER: [u8; 16] = *b"ME-COURSERA-V1\x00\x01";

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CourseraNavigationDecision {
    AllowCourseraPage,
    AllowCdnResource,
    BlockOAuthFallback { provider: &'static str, message: String },
    BlockUnsafe { message: String },
}

fn host_matches_domain(host: &str, domain: &str) -> bool {
    let h = host.to_ascii_lowercase();
    let d = domain.to_ascii_lowercase();
    h == d || h.ends_with(&format!(".{d}"))
}

pub fn classify_coursera_navigation_url(raw_url: &str) -> CourseraNavigationDecision {
    let trimmed = raw_url.trim();
    if trimmed == "about:blank" {
        return CourseraNavigationDecision::AllowCdnResource;
    }

    let Ok(parsed) = tauri::Url::parse(trimmed) else {
        return CourseraNavigationDecision::BlockUnsafe {
            message: "Blocked invalid navigation URL.".to_string(),
        };
    };

    if parsed.scheme() != "https" {
        return CourseraNavigationDecision::BlockUnsafe {
            message: format!("Blocked non-HTTPS navigation ({})", parsed.scheme()),
        };
    }

    let Some(host) = parsed.host_str().map(|s| s.to_ascii_lowercase()) else {
        return CourseraNavigationDecision::BlockUnsafe {
            message: "Blocked navigation without a valid host.".to_string(),
        };
    };

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return CourseraNavigationDecision::BlockUnsafe {
            message: "Blocked URL containing embedded credentials.".to_string(),
        };
    }

    if host.contains("xn--") {
        return CourseraNavigationDecision::BlockUnsafe {
            message: "Blocked punycode lookalike domain.".to_string(),
        };
    }

    if host == "localhost"
        || host == "127.0.0.1"
        || host == "::1"
        || host.starts_with("10.")
        || host.starts_with("192.168.")
        || host.starts_with("169.254.")
    {
        return CourseraNavigationDecision::BlockUnsafe {
            message: "Blocked local/loopback navigation from Coursera view.".to_string(),
        };
    }

    // Intercept embedded OAuth identity providers known to reject or restrict WebView2 (e.g., Google 403 disallowed_useragent)
    if host_matches_domain(&host, "accounts.google.com")
        || host_matches_domain(&host, "oauth2.googleapis.com")
        || host_matches_domain(&host, "accounts.youtube.com")
    {
        return CourseraNavigationDecision::BlockOAuthFallback {
            provider: "Google",
            message: "Google Sign-In is blocked inside embedded desktop browsers (403 disallowed_useragent). Use Coursera email/password inside ME or continue in your external browser.".to_string(),
        };
    }

    if host_matches_domain(&host, "appleid.apple.com") {
        return CourseraNavigationDecision::BlockOAuthFallback {
            provider: "Apple",
            message: "Sign in with Apple is handled outside ME's embedded browser. Continue in your external browser or use Coursera email/password.".to_string(),
        };
    }

    if host_matches_domain(&host, "facebook.com") && parsed.path().contains("oauth") {
        return CourseraNavigationDecision::BlockOAuthFallback {
            provider: "Facebook",
            message: "External social sign-in should open in your default browser. Continue in your external browser or use Coursera email/password.".to_string(),
        };
    }

    if host_matches_domain(&host, "coursera.org") {
        return CourseraNavigationDecision::AllowCourseraPage;
    }

    if host_matches_domain(&host, "courseracdn.org")
        || host_matches_domain(&host, "coursera-assessments.s3.amazonaws.com")
    {
        return CourseraNavigationDecision::AllowCdnResource;
    }

    // Allow external media/CDN hosts over HTTPS while rejecting direct arbitrary third-party redirects
    // when top-level auth/login redirects attempt to bypass Coursera domains.
    if host_matches_domain(&host, "cloudfront.net")
        || host_matches_domain(&host, "recaptcha.net")
        || host_matches_domain(&host, "gstatic.com")
        || host_matches_domain(&host, "stripe.com")
        || host_matches_domain(&host, "vimeo.com")
    {
        return CourseraNavigationDecision::AllowCdnResource;
    }

    CourseraNavigationDecision::BlockUnsafe {
        message: format!("External domain {host} is restricted from Coursera study view."),
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraBrowserBoundsInput {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub visible: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraBrowserStateDto {
    pub exists: bool,
    pub visible: bool,
    pub profile_id: String,
    pub current_url: Option<String>,
    pub last_event_reason: Option<String>,
    pub last_error: Option<String>,
    pub external_fallback_recommended: bool,
    pub profile_directory: String,
}

struct BrowserRuntimeState {
    visible: bool,
    current_url: Option<String>,
    last_event_reason: Option<String>,
    last_error: Option<String>,
    external_fallback_recommended: bool,
}

pub struct CourseraBrowserManager {
    profile_dir: PathBuf,
    inner: Arc<Mutex<BrowserRuntimeState>>,
}

impl CourseraBrowserManager {
    pub fn new(profile_dir: PathBuf) -> Self {
        Self {
            profile_dir,
            inner: Arc::new(Mutex::new(BrowserRuntimeState {
                visible: false,
                current_url: None,
                last_event_reason: None,
                last_error: None,
                external_fallback_recommended: false,
            })),
        }
    }

    pub fn profile_dir(&self) -> &Path {
        &self.profile_dir
    }

    fn snapshot_locked(&self, exists: bool, state: &BrowserRuntimeState) -> CourseraBrowserStateDto {
        CourseraBrowserStateDto {
            exists,
            visible: exists && state.visible,
            profile_id: COURSERA_PROFILE_ID.to_string(),
            current_url: state.current_url.clone(),
            last_event_reason: state.last_event_reason.clone(),
            last_error: state.last_error.clone(),
            external_fallback_recommended: state.external_fallback_recommended,
            profile_directory: self.profile_dir.to_string_lossy().to_string(),
        }
    }

    pub fn get_state(&self, app: &AppHandle) -> Result<CourseraBrowserStateDto, String> {
        let webview = app.get_webview(COURSERA_WEBVIEW_LABEL);
        let live_url = webview
            .as_ref()
            .and_then(|wv| wv.url().ok())
            .map(|u| strip_sensitive_query(u.as_str()));

        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Coursera browser state lock poisoned".to_string())?;
        if let Some(ref clean_live) = live_url {
            if matches!(
                classify_coursera_navigation_url(clean_live),
                CourseraNavigationDecision::AllowCourseraPage
            ) {
                guard.current_url = Some(clean_live.clone());
            }
        }
        Ok(self.snapshot_locked(webview.is_some(), &guard))
    }

    pub fn open_or_navigate(
        &self,
        app: &AppHandle,
        url: &str,
        bounds: CourseraBrowserBoundsInput,
        force_navigate: bool,
    ) -> Result<CourseraBrowserStateDto, String> {
        match classify_coursera_navigation_url(url) {
            CourseraNavigationDecision::AllowCourseraPage => {}
            CourseraNavigationDecision::AllowCdnResource => {
                return Err("Only official https://www.coursera.org URLs can open directly.".into());
            }
            CourseraNavigationDecision::BlockOAuthFallback { message, .. }
            | CourseraNavigationDecision::BlockUnsafe { message } => {
                return Err(message);
            }
        }

        let parsed_url = tauri::Url::parse(url.trim()).map_err(|e| format!("Invalid URL: {e}"))?;
        let main_window = app
            .get_window("main")
            .ok_or_else(|| "Main ME window is unavailable.".to_string())?;

        let (pos, size) = compute_webview_geometry(&bounds);

        if let Some(existing) = app.get_webview(COURSERA_WEBVIEW_LABEL) {
            existing.set_position(pos).map_err(|e| e.to_string())?;
            existing.set_size(size).map_err(|e| e.to_string())?;
            let current = existing.url().ok().map(|u| u.as_str().to_string());
            if force_navigate || current.as_deref() != Some(parsed_url.as_str()) {
                existing.navigate(parsed_url.clone()).map_err(|e| e.to_string())?;
            }
            let clean_url = strip_sensitive_query(parsed_url.as_str());
            let snap = {
                let mut guard = self
                    .inner
                    .lock()
                    .map_err(|_| "Coursera browser state lock poisoned".to_string())?;
                guard.visible = bounds.visible;
                if force_navigate || guard.current_url.is_none() {
                    guard.current_url = Some(clean_url);
                }
                guard.last_error = None;
                guard.last_event_reason = Some("navigated".to_string());
                guard.external_fallback_recommended = false;
                self.snapshot_locked(true, &guard)
            };
            let _ = app.emit("coursera:browser-state", &snap);
            return Ok(snap);
        }

        let state_nav = self.inner.clone();
        let app_nav = app.clone();
        let profile_dir_str_nav = self.profile_dir.to_string_lossy().to_string();

        let state_load = self.inner.clone();
        let app_load = app.clone();
        let profile_dir_str_load = self.profile_dir.to_string_lossy().to_string();

        let builder = WebviewBuilder::new(COURSERA_WEBVIEW_LABEL, WebviewUrl::External(parsed_url.clone()))
            .profile_identifier(COURSERA_PROFILE_IDENTIFIER)
            .incognito(false)
            .on_navigation(move |nav_url| {
                let raw = nav_url.as_str();
                match classify_coursera_navigation_url(raw) {
                    CourseraNavigationDecision::AllowCourseraPage => {
                        let clean = strip_sensitive_query(raw);
                        if let Ok(mut guard) = state_nav.lock() {
                            guard.current_url = Some(clean.clone());
                            guard.last_error = None;
                            guard.last_event_reason = Some("coursera_navigation".to_string());
                            guard.external_fallback_recommended = false;
                            let snap = CourseraBrowserStateDto {
                                exists: true,
                                visible: guard.visible,
                                profile_id: COURSERA_PROFILE_ID.to_string(),
                                current_url: guard.current_url.clone(),
                                last_event_reason: guard.last_event_reason.clone(),
                                last_error: guard.last_error.clone(),
                                external_fallback_recommended: false,
                                profile_directory: profile_dir_str_nav.clone(),
                            };
                            let _ = app_nav.emit("coursera:browser-state", &snap);
                        }
                        true
                    }
                    CourseraNavigationDecision::AllowCdnResource => true,
                    CourseraNavigationDecision::BlockOAuthFallback { message, .. } => {
                        if let Ok(mut guard) = state_nav.lock() {
                            guard.last_error = Some(message);
                            guard.last_event_reason = Some("oauth_embedded_blocked".to_string());
                            guard.external_fallback_recommended = true;
                            let snap = CourseraBrowserStateDto {
                                exists: true,
                                visible: guard.visible,
                                profile_id: COURSERA_PROFILE_ID.to_string(),
                                current_url: guard.current_url.clone(),
                                last_event_reason: guard.last_event_reason.clone(),
                                last_error: guard.last_error.clone(),
                                external_fallback_recommended: true,
                                profile_directory: profile_dir_str_nav.clone(),
                            };
                            let _ = app_nav.emit("coursera:browser-state", &snap);
                        }
                        false
                    }
                    CourseraNavigationDecision::BlockUnsafe { message } => {
                        if let Ok(mut guard) = state_nav.lock() {
                            guard.last_error = Some(message);
                            guard.last_event_reason = Some("blocked_navigation".to_string());
                            let snap = CourseraBrowserStateDto {
                                exists: true,
                                visible: guard.visible,
                                profile_id: COURSERA_PROFILE_ID.to_string(),
                                current_url: guard.current_url.clone(),
                                last_event_reason: guard.last_event_reason.clone(),
                                last_error: guard.last_error.clone(),
                                external_fallback_recommended: guard.external_fallback_recommended,
                                profile_directory: profile_dir_str_nav.clone(),
                            };
                            let _ = app_nav.emit("coursera:browser-state", &snap);
                        }
                        false
                    }
                }
            })
            .on_page_load(move |webview, payload| {
                if matches!(payload.event(), PageLoadEvent::Finished) {
                    if let Ok(live) = webview.url() {
                        let clean = strip_sensitive_query(live.as_str());
                        if matches!(
                            classify_coursera_navigation_url(&clean),
                            CourseraNavigationDecision::AllowCourseraPage
                        ) {
                            if let Ok(mut guard) = state_load.lock() {
                                guard.current_url = Some(clean);
                                guard.last_event_reason = Some("page_loaded".to_string());
                                let snap = CourseraBrowserStateDto {
                                    exists: true,
                                    visible: guard.visible,
                                    profile_id: COURSERA_PROFILE_ID.to_string(),
                                    current_url: guard.current_url.clone(),
                                    last_event_reason: guard.last_event_reason.clone(),
                                    last_error: guard.last_error.clone(),
                                    external_fallback_recommended: guard.external_fallback_recommended,
                                    profile_directory: profile_dir_str_load.clone(),
                                };
                                let _ = app_load.emit("coursera:browser-state", &snap);
                            }
                        }
                    }
                }
            });

        main_window
            .add_child(builder, pos, size)
            .map_err(|e| format!("Failed creating Coursera WebView: {e}"))?;

        let snap = {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| "Coursera browser state lock poisoned".to_string())?;
            guard.visible = bounds.visible;
            guard.current_url = Some(strip_sensitive_query(parsed_url.as_str()));
            guard.last_error = None;
            guard.last_event_reason = Some("created".to_string());
            guard.external_fallback_recommended = false;
            self.snapshot_locked(true, &guard)
        };
        let _ = app.emit("coursera:browser-state", &snap);
        Ok(snap)
    }

    pub fn set_bounds(
        &self,
        app: &AppHandle,
        bounds: CourseraBrowserBoundsInput,
    ) -> Result<CourseraBrowserStateDto, String> {
        let existing = app.get_webview(COURSERA_WEBVIEW_LABEL);
        if let Some(ref webview) = existing {
            let (pos, size) = compute_webview_geometry(&bounds);
            webview.set_position(pos).map_err(|e| e.to_string())?;
            webview.set_size(size).map_err(|e| e.to_string())?;
        }
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Coursera browser state lock poisoned".to_string())?;
        guard.visible = existing.is_some() && bounds.visible;
        Ok(self.snapshot_locked(existing.is_some(), &guard))
    }

    pub fn close(&self, app: &AppHandle) -> Result<(), String> {
        if let Some(existing) = app.get_webview(COURSERA_WEBVIEW_LABEL) {
            existing.close().map_err(|e| e.to_string())?;
        }
        if let Ok(mut guard) = self.inner.lock() {
            guard.visible = false;
            guard.last_event_reason = Some("closed".to_string());
        }
        Ok(())
    }

    pub fn capture_current_lesson_url(
        &self,
        app: &AppHandle,
        store: &LearningStore,
        course_id: &str,
        lesson_id: &str,
        fallback_url: Option<String>,
    ) -> Result<CourseraCourseAggregateDto, String> {
        let live_url = app
            .get_webview(COURSERA_WEBVIEW_LABEL)
            .and_then(|wv| wv.url().ok())
            .map(|u| u.as_str().to_string());

        let candidate_raw = fallback_url
            .filter(|u| !u.trim().is_empty())
            .or(live_url)
            .ok_or_else(|| "Open the lesson in Coursera first so ME can save its link.".to_string())?;

        // Strip tracking params while preserving full lesson path
        let clean = strip_sensitive_query(&candidate_raw);
        let (normalized, _) = validate_and_normalize_coursera_url(&clean, false)?;
        let _ = now_utc_iso();

        update_coursera_lesson_url(
            store,
            UpdateCourseraLessonUrlInput {
                course_id: course_id.to_string(),
                lesson_id: lesson_id.to_string(),
                external_url: Some(normalized),
                url_verification_status: "user_confirmed".to_string(),
            },
        )
    }
}

fn compute_webview_geometry(bounds: &CourseraBrowserBoundsInput) -> (LogicalPosition<i32>, LogicalSize<i32>) {
    if bounds.visible && bounds.width > 1 && bounds.height > 1 {
        (
            LogicalPosition::new(bounds.x, bounds.y),
            LogicalSize::new(bounds.width.max(1), bounds.height.max(1)),
        )
    } else {
        (LogicalPosition::new(-10000, -10000), LogicalSize::new(1, 1))
    }
}

pub fn strip_sensitive_query(raw_url: &str) -> String {
    let Ok(mut parsed) = tauri::Url::parse(raw_url) else {
        return raw_url.to_string();
    };
    let pairs: Vec<(String, String)> = parsed
        .query_pairs()
        .filter(|(k, _)| {
            let lk = k.to_ascii_lowercase();
            !matches!(
                lk.as_str(),
                "token" | "code" | "auth" | "cauth" | "access_token" | "id_token" | "utm_source" | "utm_medium" | "utm_campaign" | "utm_term" | "utm_content"
            )
        })
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    if pairs.is_empty() {
        parsed.set_query(None);
    } else {
        let mut qp = parsed.query_pairs_mut();
        qp.clear();
        for (k, v) in pairs {
            qp.append_pair(&k, &v);
        }
    }
    parsed.set_fragment(None);
    parsed.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn navigation_security_policy_enforces_coursera_isolation_and_google_oauth_fallback() {
        assert_eq!(
            classify_coursera_navigation_url("https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai"),
            CourseraNavigationDecision::AllowCourseraPage
        );
        assert_eq!(
            classify_coursera_navigation_url("https://www.coursera.org/?authMode=login"),
            CourseraNavigationDecision::AllowCourseraPage
        );
        assert!(matches!(
            classify_coursera_navigation_url("https://accounts.google.com/o/oauth2/v2/auth?client_id=123"),
            CourseraNavigationDecision::BlockOAuthFallback { provider: "Google", .. }
        ));
        assert!(matches!(
            classify_coursera_navigation_url("tauri://localhost/index.html"),
            CourseraNavigationDecision::BlockUnsafe { .. }
        ));
        assert!(matches!(
            classify_coursera_navigation_url("http://www.coursera.org/learn/dlai-agentic-ai"),
            CourseraNavigationDecision::BlockUnsafe { .. }
        ));
        assert!(matches!(
            classify_coursera_navigation_url("https://127.0.0.1:1420/steal"),
            CourseraNavigationDecision::BlockUnsafe { .. }
        ));
        assert!(matches!(
            classify_coursera_navigation_url("https://coursera.org.evil.example/login"),
            CourseraNavigationDecision::BlockUnsafe { .. }
        ));
    }

    #[test]
    fn strip_sensitive_query_never_retains_tokens_or_tracking() {
        let cleaned = strip_sensitive_query("https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai?utm_source=x&token=secret123&trk=abc");
        assert!(!cleaned.contains("secret123"));
        assert!(!cleaned.contains("utm_source"));
        assert!(cleaned.starts_with("https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai"));
    }
}
