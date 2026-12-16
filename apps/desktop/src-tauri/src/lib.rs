mod coursera_browser;
mod coursera_companion;
mod coursera_daily_goals;
mod coursera_store;
mod coursera_timer;
mod cs50_provider;
mod exam_store;
mod learn_store;
mod links_store;
mod plan_store;
mod local_ai;
mod migrations;
mod vault_key;
mod youtube_meta;

use serde::Serialize;
use std::sync::Arc;
use tauri::{Manager, State};

use cs50_provider::Cs50DiscoveryResult;
use exam_store::{
    detect_local_ai_runtime, AssessmentDefinitionDto, LocalAiRuntimeReportDto,
    SaveAssessmentBundleInput, SaveExamAnswerInput, SaveTranscriptBundleInput,
    SessionExamOverviewDto, SessionIntelligenceBundleDto, StartExamAttemptInput,
    SubmitExamAttemptInput, TranscriptSourceDto, ExamResultDto,
};
use learn_store::{
    AcceptIntentionalSkipInput, AcceptIntentionalSkipResult, BoundaryRecoveryResult,
    CompleteSessionInput, CompleteSessionOutcome, CreateCourseInput, DailySkipBudgetDto,
    LearningContentReferenceDto, LearningCourseAggregateDto, LearningStore,
    LegacyShortPlanUpgradePreviewDto, ProgressionOutboxItemDto, RecordWatchTickInput,
    RegenerateFuturePlanInput, RepairCourseInput, SaveCheckpointInput, TodayLearningOverviewDto,
    UpsertNoteInput, WatchTickPersistedSummary,
};
use links_store::{
    AddSavedLinkInput, CreateLinkCategoryInput, DeleteLinkCategoryInput, LinkCategoryDto,
    LinksWorkspaceDto, RenameLinkCategoryInput, ReorderSavedLinksInput, SavedLinkDto,
    UpdateSavedLinkInput,
};
use local_ai::{GroundedPassageInput, LocalAiManager, LocalLlmGenerationResult};
use youtube_meta::{ApiKeyTestResult, YouTubeCaptionProbeResult, YouTubeMetadataResponse};

struct AppLearningState {
    store: Arc<LearningStore>,
    local_ai: Arc<LocalAiManager>,
    coursera_timer: Arc<coursera_timer::CourseraTimerService>,
    coursera_browser: Arc<coursera_browser::CourseraBrowserManager>,
    companion_dir: std::path::PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpikeReportSummary {
    pub app_version: String,
    pub platform: String,
    pub s01_note: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LearningStorageStatus {
    pub encrypted_cipher: String,
    pub api_key_configured: bool,
    pub db_initialized: bool,
}

#[tauri::command]
fn get_phase01_runtime_info() -> SpikeReportSummary {
    SpikeReportSummary {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        platform: std::env::consts::OS.to_string(),
        s01_note: "S01 validation target ready".to_string(),
    }
}

#[tauri::command]
fn get_learning_storage_status(state: State<'_, AppLearningState>) -> LearningStorageStatus {
    LearningStorageStatus {
        encrypted_cipher: "SQLCipher AES-256-CBC (Windows DPAPI DEK)".to_string(),
        api_key_configured: vault_key::has_youtube_api_key(&state.store.vault_dir),
        db_initialized: state.store.db_path.exists(),
    }
}

#[tauri::command]
fn set_youtube_api_key(state: State<'_, AppLearningState>, api_key: String) -> Result<LearningStorageStatus, String> {
    vault_key::save_youtube_api_key(&state.store.vault_dir, &api_key)?;
    Ok(get_learning_storage_status(state))
}

#[tauri::command]
fn clear_youtube_api_key(state: State<'_, AppLearningState>) -> Result<LearningStorageStatus, String> {
    vault_key::clear_youtube_api_key(&state.store.vault_dir)?;
    Ok(get_learning_storage_status(state))
}

#[tauri::command]
async fn test_youtube_api_key(
    state: State<'_, AppLearningState>,
    api_key: Option<String>,
) -> Result<ApiKeyTestResult, String> {
    let vault_dir = state.store.vault_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let key_to_test = match api_key {
            Some(k) if !k.trim().is_empty() => k,
            _ => vault_key::load_youtube_api_key(&vault_dir)?
                .ok_or_else(|| "No YouTube Data API key is configured yet.".to_string())?,
        };
        youtube_meta::test_youtube_api_key(&key_to_test)
    })
    .await
    .map_err(|e| format!("API key check task failed: {e}"))?
}

#[tauri::command]
fn flag_course_repair_required(
    state: State<'_, AppLearningState>,
    course_id: String,
    reason: String,
    updated_at_utc: String,
) -> Result<LearningCourseAggregateDto, String> {
    state
        .store
        .flag_course_repair_required(&course_id, &reason, &updated_at_utc)
}

#[tauri::command]
fn repair_course_with_verified_metadata(
    state: State<'_, AppLearningState>,
    input: RepairCourseInput,
) -> Result<LearningCourseAggregateDto, String> {
    state.store.repair_course_with_verified_metadata(input)
}

#[tauri::command]
fn list_progression_outbox(
    state: State<'_, AppLearningState>,
) -> Result<Vec<ProgressionOutboxItemDto>, String> {
    state.store.list_progression_outbox()
}

#[tauri::command]
fn mark_progression_outbox_applied(
    state: State<'_, AppLearningState>,
    event_id: String,
    updated_at_utc: String,
) -> Result<(), String> {
    state
        .store
        .mark_progression_outbox_applied(&event_id, &updated_at_utc)
}

#[tauri::command]
async fn fetch_youtube_metadata(
    state: State<'_, AppLearningState>,
    video_id: Option<String>,
    playlist_id: Option<String>,
) -> Result<YouTubeMetadataResponse, String> {
    let vault_dir = state.store.vault_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let key = vault_key::load_youtube_api_key(&vault_dir)?;
        youtube_meta::resolve_youtube_metadata(video_id.as_deref(), playlist_id.as_deref(), key.as_deref())
    })
    .await
    .map_err(|e| format!("Metadata worker task failed: {e}"))?
}

#[tauri::command]
fn create_course_with_plan(
    state: State<'_, AppLearningState>,
    input: CreateCourseInput,
) -> Result<LearningCourseAggregateDto, String> {
    state.store.create_course_with_plan(input)
}

#[tauri::command]
fn list_courses(
    state: State<'_, AppLearningState>,
    today_local_date: Option<String>,
) -> Result<Vec<LearningCourseAggregateDto>, String> {
    state.store.list_courses(today_local_date.as_deref())
}

#[tauri::command]
fn get_course_aggregate(
    state: State<'_, AppLearningState>,
    course_id: String,
    today_local_date: Option<String>,
) -> Result<LearningCourseAggregateDto, String> {
    state
        .store
        .get_course_aggregate(&course_id, today_local_date.as_deref())
}

#[tauri::command]
fn save_playback_checkpoint(
    state: State<'_, AppLearningState>,
    input: SaveCheckpointInput,
) -> Result<(), String> {
    state.store.save_playback_checkpoint(input)
}

#[tauri::command]
fn record_watched_interval(
    state: State<'_, AppLearningState>,
    input: RecordWatchTickInput,
) -> Result<WatchTickPersistedSummary, String> {
    state.store.record_watched_interval(input)
}

#[tauri::command]
fn complete_learning_session(
    state: State<'_, AppLearningState>,
    input: CompleteSessionInput,
) -> Result<CompleteSessionOutcome, String> {
    state.store.complete_learning_session(input)
}

#[tauri::command]
fn update_course_meta_or_status(
    state: State<'_, AppLearningState>,
    course_id: String,
    title: Option<String>,
    short_title: Option<String>,
    status: Option<String>,
    updated_at_utc: String,
) -> Result<LearningCourseAggregateDto, String> {
    state.store.update_course_meta_or_status(
        &course_id,
        title.as_deref(),
        short_title.as_deref(),
        status.as_deref(),
        &updated_at_utc,
    )
}

#[tauri::command]
fn get_daily_skip_budget(
    state: State<'_, AppLearningState>,
    course_id: String,
    civil_date_local: String,
    timezone_id: String,
    now_utc: String,
) -> Result<DailySkipBudgetDto, String> {
    state.store.get_daily_skip_budget(
        &course_id,
        &civil_date_local,
        &timezone_id,
        &now_utc,
    )
}

#[tauri::command]
fn accept_intentional_skip(
    state: State<'_, AppLearningState>,
    input: AcceptIntentionalSkipInput,
) -> Result<AcceptIntentionalSkipResult, String> {
    state.store.accept_intentional_skip(input)
}

#[tauri::command]
fn update_session_state(
    state: State<'_, AppLearningState>,
    session_id: String,
    new_state: String,
    updated_at_utc: String,
) -> Result<(), String> {
    state
        .store
        .update_session_state(&session_id, &new_state, &updated_at_utc)
}

#[tauri::command]
fn regenerate_future_sessions(
    state: State<'_, AppLearningState>,
    input: RegenerateFuturePlanInput,
) -> Result<LearningCourseAggregateDto, String> {
    state.store.regenerate_future_sessions(input)
}

#[tauri::command]
fn delete_course_atomic(
    state: State<'_, AppLearningState>,
    course_id: String,
) -> Result<(), String> {
    state.store.delete_course_atomic(&course_id)
}

#[tauri::command]
fn upsert_course_content_ref(
    state: State<'_, AppLearningState>,
    input: UpsertNoteInput,
) -> Result<LearningContentReferenceDto, String> {
    state.store.upsert_course_content_ref(input)
}

#[tauri::command]
fn delete_course_content_ref(
    state: State<'_, AppLearningState>,
    note_id: String,
) -> Result<(), String> {
    state.store.delete_course_content_ref(&note_id)
}

#[tauri::command]
fn get_tutor_revision(state: State<'_, AppLearningState>, session_id: String) -> Result<String,String> {
    state.store.get_tutor_revision(&session_id)
}
#[tauri::command]
fn save_tutor_revision(state: State<'_, AppLearningState>, session_id: String, state_json: String) -> Result<(),String> {
    state.store.save_tutor_revision(&session_id,&state_json)
}

#[tauri::command]
fn get_today_learning_overview(
    state: State<'_, AppLearningState>,
    today_local_date: String,
    recent_7_dates: Vec<String>,
) -> Result<TodayLearningOverviewDto, String> {
    state
        .store
        .get_today_learning_overview(&today_local_date, &recent_7_dates)
}

#[tauri::command]
fn save_course_transcript_bundle(
    state: State<'_, AppLearningState>,
    input: SaveTranscriptBundleInput,
) -> Result<TranscriptSourceDto, String> {
    state.store.save_course_transcript_bundle(input)
}

#[tauri::command]
fn get_session_intelligence_bundle(
    state: State<'_, AppLearningState>,
    course_id: String,
    session_id: String,
) -> Result<SessionIntelligenceBundleDto, String> {
    state
        .store
        .get_session_intelligence_bundle(&course_id, &session_id)
}

#[tauri::command]
fn save_exam_coverage_and_assessment(
    state: State<'_, AppLearningState>,
    input: SaveAssessmentBundleInput,
) -> Result<AssessmentDefinitionDto, String> {
    state.store.save_exam_coverage_and_assessment(input)
}

#[tauri::command]
fn replace_legacy_exam(state: State<'_, AppLearningState>, session_id: String, assessment_id: String) -> Result<(), String> {
    state.store.replace_legacy_exam(&session_id, &assessment_id)
}

#[tauri::command]
fn start_or_resume_exam_attempt(
    state: State<'_, AppLearningState>,
    input: StartExamAttemptInput,
) -> Result<SessionExamOverviewDto, String> {
    state.store.start_or_resume_exam_attempt(input)
}

#[tauri::command]
fn save_exam_answer(
    state: State<'_, AppLearningState>,
    input: SaveExamAnswerInput,
) -> Result<(), String> {
    state.store.save_exam_answer(input)
}

#[tauri::command]
fn submit_or_expire_exam_attempt(
    state: State<'_, AppLearningState>,
    input: SubmitExamAttemptInput,
) -> Result<ExamResultDto, String> {
    state.store.submit_or_expire_exam_attempt(input)
}

#[tauri::command]
fn get_session_exam_overview(
    state: State<'_, AppLearningState>,
    session_id: String,
) -> Result<SessionExamOverviewDto, String> {
    state.store.get_session_exam_overview(&session_id)
}

#[tauri::command]
fn get_local_ai_runtime_report() -> LocalAiRuntimeReportDto {
    detect_local_ai_runtime()
}

#[tauri::command]
fn recover_session_boundary_gap(
    state: State<'_, AppLearningState>,
    course_id: String,
    session_id: String,
    now_utc: String,
) -> Result<BoundaryRecoveryResult, String> {
    state
        .store
        .recover_session_boundary_gap(&course_id, &session_id, &now_utc)
}

#[tauri::command]
fn preview_legacy_short_plan_upgrade(
    state: State<'_, AppLearningState>,
    course_id: String,
    today_local_date: String,
) -> Result<LegacyShortPlanUpgradePreviewDto, String> {
    state
        .store
        .preview_legacy_short_plan_upgrade(&course_id, &today_local_date)
}

#[tauri::command]
fn apply_legacy_short_plan_upgrade(
    state: State<'_, AppLearningState>,
    course_id: String,
    today_local_date: String,
    preferred_time_local: Option<String>,
    updated_at_utc: String,
) -> Result<LearningCourseAggregateDto, String> {
    state.store.apply_legacy_short_plan_upgrade(
        &course_id,
        &today_local_date,
        preferred_time_local,
        &updated_at_utc,
    )
}

#[tauri::command]
async fn discover_official_cs50_resources(
    state: State<'_, AppLearningState>,
    course_id: String,
    track_hint: Option<String>,
    now_utc: String,
) -> Result<Cs50DiscoveryResult, String> {
    let store = Arc::clone(&state.store);
    tauri::async_runtime::spawn_blocking(move || {
        cs50_provider::discover_official_cs50_resources(
            &store,
            &course_id,
            track_hint.as_deref(),
            &now_utc,
        )
    })
    .await
    .map_err(|e| format!("CS50 resource discovery task failed: {e}"))?
}

#[tauri::command]
async fn import_cs50_lecture_srt_with_mapping(
    state: State<'_, AppLearningState>,
    course_id: String,
    source_video_id: String,
    video_id: String,
    lecture_key: String,
    lecture_title: String,
    srt_url: String,
    compilation_start_sec: u64,
    compilation_end_sec: u64,
    verified_status: String,
    now_utc: String,
) -> Result<TranscriptSourceDto, String> {
    let store = Arc::clone(&state.store);
    tauri::async_runtime::spawn_blocking(move || {
        cs50_provider::import_cs50_lecture_srt_with_mapping(
            &store,
            &course_id,
            &source_video_id,
            &video_id,
            &lecture_key,
            &lecture_title,
            &srt_url,
            compilation_start_sec,
            compilation_end_sec,
            &verified_status,
            &now_utc,
        )
    })
    .await
    .map_err(|e| format!("CS50 lecture transcript import task failed: {e}"))?
}

#[tauri::command]
async fn fetch_teaching_reference(source_id: String) -> Result<String,String> {
    tauri::async_runtime::spawn_blocking(move || cs50_provider::fetch_teaching_reference(&source_id)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn generate_grounded_questions_local_llm(
    state: State<'_, AppLearningState>,
    course_title: String,
    passages: Vec<GroundedPassageInput>,
    question_count: u32,
) -> Result<LocalLlmGenerationResult, String> {
    let ai = Arc::clone(&state.local_ai);
    tauri::async_runtime::spawn_blocking(move || {
        ai.generate_grounded_questions(&course_title, &passages, question_count)
    })
    .await
    .map_err(|e| format!("Local LLM question generation task failed: {e}"))
}

#[tauri::command]
fn cancel_local_llm_generation(state: State<'_, AppLearningState>) {
    state.local_ai.cancel_generation();
    state.local_ai.shutdown_idle_or_all(true);
}

#[tauri::command]
async fn probe_youtube_captions(
    state: State<'_, AppLearningState>,
    video_id: String,
) -> Result<YouTubeCaptionProbeResult, String> {
    let key = vault_key::load_youtube_api_key(&state.store.vault_dir).unwrap_or(None);
    tauri::async_runtime::spawn_blocking(move || {
        youtube_meta::probe_youtube_captions_metadata(&video_id, key.as_deref())
    })
    .await
    .map_err(|e| format!("Caption metadata probe failed: {e}"))
}

#[tauri::command]
fn list_plan_window(state: State<'_, AppLearningState>, start: i64, end: i64) -> Result<Vec<plan_store::PlanItem>, String> {
    plan_store::list_window(&state.store, start, end)
}

#[tauri::command]
fn save_plan_blocks(state: State<'_, AppLearningState>, blocks: Vec<plan_store::PlanBlock>) -> Result<(), String> {
    plan_store::save_blocks(&state.store, blocks)
}

#[tauri::command]
fn delete_plan_block(state: State<'_, AppLearningState>, id: String) -> Result<(), String> {
    plan_store::delete_block(&state.store, &id)
}

#[tauri::command]
fn set_plan_block_completed(state: State<'_, AppLearningState>, id: String, completed: bool) -> Result<(), String> {
    plan_store::set_completed(&state.store, &id, completed)
}

#[tauri::command]
fn add_plan_block_elapsed(state: State<'_, AppLearningState>, id: String, elapsed_sec: i64) -> Result<(), String> {
    plan_store::add_elapsed(&state.store, &id, elapsed_sec)
}

#[tauri::command]
fn list_links_workspace(state: State<'_, AppLearningState>) -> Result<LinksWorkspaceDto, String> {
    links_store::list_links_workspace(&state.store)
}

#[tauri::command]
fn reorder_saved_links(
    state: State<'_, AppLearningState>,
    input: ReorderSavedLinksInput,
) -> Result<(), String> {
    links_store::reorder_saved_links(&state.store, input)
}

#[tauri::command]
fn create_link_category(
    state: State<'_, AppLearningState>,
    input: CreateLinkCategoryInput,
) -> Result<LinkCategoryDto, String> {
    links_store::create_link_category(&state.store, input)
}

#[tauri::command]
fn rename_link_category(
    state: State<'_, AppLearningState>,
    input: RenameLinkCategoryInput,
) -> Result<LinkCategoryDto, String> {
    links_store::rename_link_category(&state.store, input)
}

#[tauri::command]
fn delete_link_category(
    state: State<'_, AppLearningState>,
    input: DeleteLinkCategoryInput,
) -> Result<(), String> {
    links_store::delete_link_category(&state.store, input)
}

#[tauri::command]
fn add_saved_link(
    state: State<'_, AppLearningState>,
    input: AddSavedLinkInput,
) -> Result<SavedLinkDto, String> {
    links_store::add_saved_link(&state.store, input)
}

#[tauri::command]
fn update_saved_link(
    state: State<'_, AppLearningState>,
    input: UpdateSavedLinkInput,
) -> Result<SavedLinkDto, String> {
    links_store::update_saved_link(&state.store, input)
}

#[tauri::command]
fn delete_saved_link(state: State<'_, AppLearningState>, link_id: String) -> Result<(), String> {
    links_store::delete_saved_link(&state.store, &link_id)
}

#[tauri::command]
async fn refresh_link_icon(
    state: State<'_, AppLearningState>,
    link_id: String,
    force: Option<bool>,
) -> Result<SavedLinkDto, String> {
    let store = state.store.clone();
    let force_flag = force.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        links_store::refresh_link_icon(&store, &link_id, force_flag)
    })
    .await
    .map_err(|e| format!("Website icon retrieval task failed: {e}"))?
}

#[tauri::command]
fn open_external_link(url: String) -> Result<(), String> {
    links_store::open_external_link(&url)
}

pub fn try_coursera_native_host() -> bool {
    if std::env::args().nth(1).as_deref().is_some_and(coursera_companion::is_native_origin) {
        let _ = coursera_companion::run_native_host();
        return true;
    }
    false
}

#[tauri::command]
fn sync_coursera_companion(state: State<'_, AppLearningState>) -> Result<coursera_companion::CompanionStatus, String> {
    coursera_companion::synchronize(&state.store, &state.companion_dir)
}

#[tauri::command]
fn coursera_goal_window(state: State<'_, AppLearningState>, course_id: String, days: Vec<coursera_daily_goals::GoalDay>) -> Result<Vec<coursera_daily_goals::DailyGoal>, String> {
    coursera_daily_goals::read_window(&state.store, &course_id, days)
}

#[tauri::command]
fn coursera_daily_goal(state: State<'_, AppLearningState>, course_id: String, date_local: String, day_start_sec: i64, day_end_sec: i64, reported_seconds: Option<i64>) -> Result<coursera_daily_goals::DailyGoal, String> {
    coursera_daily_goals::get_goal(&state.store, &course_id, &date_local, day_start_sec, day_end_sec, reported_seconds)
}

#[tauri::command]
fn list_coursera_courses(state: State<'_, AppLearningState>) -> Result<Vec<coursera_store::CourseraCourseAggregateDto>, String> {
    coursera_store::list_coursera_courses(&state.store)
}

#[tauri::command]
fn get_coursera_course(state: State<'_, AppLearningState>, course_id: String) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::get_coursera_course(&state.store, &course_id)
}

#[tauri::command]
fn create_coursera_course(state: State<'_, AppLearningState>, input: coursera_store::CreateCourseraCourseInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::create_coursera_course(&state.store, input)
}

#[tauri::command]
fn import_coursera_curriculum(
    state: State<'_, AppLearningState>,
    input: coursera_store::ImportCourseraCurriculumInput,
) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::import_coursera_curriculum(&state.store, input)
}

#[tauri::command]
fn update_coursera_course(state: State<'_, AppLearningState>, input: coursera_store::UpdateCourseraCourseInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::update_coursera_course(&state.store, input)
}

#[tauri::command]
fn delete_coursera_course(state: State<'_, AppLearningState>, course_id: String, confirmed: bool) -> Result<(), String> {
    coursera_store::delete_coursera_course(&state.store, &course_id, confirmed)
}

#[tauri::command]
fn upsert_coursera_module(state: State<'_, AppLearningState>, input: coursera_store::UpsertCourseraModuleInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::upsert_coursera_module(&state.store, input)
}

#[tauri::command]
fn delete_coursera_module(state: State<'_, AppLearningState>, course_id: String, module_id: String) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::delete_coursera_module(&state.store, &course_id, &module_id)
}

#[tauri::command]
fn reorder_coursera_modules(state: State<'_, AppLearningState>, input: coursera_store::ReorderCourseraModulesInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::reorder_coursera_modules(&state.store, input)
}

#[tauri::command]
fn upsert_coursera_lesson(state: State<'_, AppLearningState>, input: coursera_store::UpsertCourseraLessonInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::upsert_coursera_lesson(&state.store, input)
}

#[tauri::command]
fn delete_coursera_lesson(state: State<'_, AppLearningState>, course_id: String, lesson_id: String) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::delete_coursera_lesson(&state.store, &course_id, &lesson_id)
}

#[tauri::command]
fn reorder_coursera_lessons(state: State<'_, AppLearningState>, input: coursera_store::ReorderCourseraLessonsInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::reorder_coursera_lessons(&state.store, input)
}

#[tauri::command]
fn update_coursera_lesson_progress(state: State<'_, AppLearningState>, input: coursera_store::UpdateCourseraLessonProgressInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::update_coursera_lesson_progress(&state.store, input)
}

#[tauri::command]
fn confirm_coursera_schedule(state: State<'_, AppLearningState>, input: coursera_store::ConfirmCourseraScheduleInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::confirm_coursera_schedule(&state.store, input)
}

#[tauri::command]
fn reschedule_coursera_session(state: State<'_, AppLearningState>, input: coursera_store::RescheduleCourseraSessionInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::reschedule_coursera_session(&state.store, input)
}

#[tauri::command]
fn start_coursera_session(state: State<'_, AppLearningState>, input: coursera_store::StartCourseraSessionInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    state.coursera_timer.start_or_resume(input, true)
}

#[tauri::command]
fn pause_coursera_session(state: State<'_, AppLearningState>, input: coursera_store::TimerSessionCheckpointInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    let ov = if input.cumulative_elapsed_seconds > 0 { Some(input.cumulative_elapsed_seconds) } else { None };
    state.coursera_timer.pause(&input.course_id, &input.session_id, &input.checkpoint_id, ov, input.expected_version)
}

#[tauri::command]
fn resume_coursera_session(state: State<'_, AppLearningState>, input: coursera_store::StartCourseraSessionInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    state.coursera_timer.start_or_resume(input, true)
}

#[tauri::command]
fn save_coursera_timer_checkpoint(state: State<'_, AppLearningState>, input: coursera_store::TimerSessionCheckpointInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    let ov = if input.cumulative_elapsed_seconds > 0 { Some(input.cumulative_elapsed_seconds) } else { None };
    state.coursera_timer.checkpoint(&input.course_id, &input.session_id, &input.checkpoint_id, ov, input.expected_version)
}

#[tauri::command]
fn finish_coursera_session(state: State<'_, AppLearningState>, input: coursera_store::TimerSessionCheckpointInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    let ov = if input.cumulative_elapsed_seconds > 0 { Some(input.cumulative_elapsed_seconds) } else { None };
    state.coursera_timer.finish(&input.course_id, &input.session_id, &input.checkpoint_id, ov, input.expected_version)
}

#[tauri::command]
fn switch_coursera_active_lesson(state: State<'_, AppLearningState>, input: coursera_store::SwitchCourseraActiveLessonInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    state.coursera_timer.switch_active_lesson(input)
}

#[tauri::command]
fn get_coursera_active_timer_state(state: State<'_, AppLearningState>) -> Result<Option<coursera_timer::CourseraTimerSnapshotDto>, String> {
    state.coursera_timer.get_active_snapshot()
}

#[tauri::command]
fn notify_coursera_system_suspend(state: State<'_, AppLearningState>) -> Result<(), String> {
    state.coursera_timer.notify_system_suspend()
}

#[tauri::command]
fn notify_coursera_system_resume(state: State<'_, AppLearningState>) -> Result<Option<coursera_timer::CourseraTimerSnapshotDto>, String> {
    state.coursera_timer.notify_system_resume()
}

#[tauri::command]
fn recover_interrupted_coursera_sessions(state: State<'_, AppLearningState>) -> Result<coursera_store::CourseraRecoveryOutcomeDto, String> {
    state.coursera_timer.recover_if_orphaned()
}

#[tauri::command]
fn extend_coursera_lesson_estimate(state: State<'_, AppLearningState>, course_id: String, lesson_id: String, additional_minutes: i64) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::extend_coursera_lesson_estimate(&state.store, &course_id, &lesson_id, additional_minutes)
}

#[tauri::command]
fn set_coursera_course_access(state: State<'_, AppLearningState>, input: coursera_store::SetCourseraCourseAccessInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::set_coursera_course_access(&state.store, input)
}

#[tauri::command]
fn update_coursera_lesson_url(state: State<'_, AppLearningState>, input: coursera_store::UpdateCourseraLessonUrlInput) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    coursera_store::update_coursera_lesson_url(&state.store, input)
}

#[tauri::command]
fn switch_coursera_account(state: State<'_, AppLearningState>, input: coursera_store::SwitchCourseraAccountInput) -> Result<usize, String> {
    coursera_store::switch_coursera_account(&state.store, input)
}

#[tauri::command]
async fn open_or_navigate_coursera_webview(
    app: tauri::AppHandle,
    state: State<'_, AppLearningState>,
    url: String,
    bounds: coursera_browser::CourseraBrowserBoundsInput,
    force_navigate: Option<bool>,
) -> Result<coursera_browser::CourseraBrowserStateDto, String> {
    state.coursera_browser.open_or_navigate(&app, &url, bounds, force_navigate.unwrap_or(false))
}

#[tauri::command]
async fn set_coursera_webview_bounds(
    app: tauri::AppHandle,
    state: State<'_, AppLearningState>,
    bounds: coursera_browser::CourseraBrowserBoundsInput,
) -> Result<coursera_browser::CourseraBrowserStateDto, String> {
    state.coursera_browser.set_bounds(&app, bounds)
}

#[tauri::command]
async fn get_coursera_webview_state(
    app: tauri::AppHandle,
    state: State<'_, AppLearningState>,
) -> Result<coursera_browser::CourseraBrowserStateDto, String> {
    state.coursera_browser.get_state(&app)
}

#[tauri::command]
async fn capture_current_coursera_lesson_url(
    app: tauri::AppHandle,
    state: State<'_, AppLearningState>,
    course_id: String,
    lesson_id: String,
    fallback_url: Option<String>,
) -> Result<coursera_store::CourseraCourseAggregateDto, String> {
    state.coursera_browser.capture_current_lesson_url(&app, &state.store, &course_id, &lesson_id, fallback_url)
}

#[tauri::command]
async fn close_coursera_webview(
    app: tauri::AppHandle,
    state: State<'_, AppLearningState>,
) -> Result<(), String> {
    state.coursera_browser.close(&app)
}

#[cfg(test)]
mod s01_sqlcipher_tests {
    use rusqlite::Connection;
    use std::path::PathBuf;

    #[test]
    fn s01_verify_sqlcipher_encryption_and_wrong_key_rejection() {
        let mut db_path: PathBuf = std::env::temp_dir();
        db_path.push("me_s01_synthetic_test.db");
        let _ = std::fs::remove_file(&db_path);

        {
            let conn = Connection::open(&db_path).expect("open encrypted db");
            conn.pragma_update(None, "key", "me-synthetic-s01-key-256")
                .expect("apply sqlcipher key");
            conn.execute_batch(
                "CREATE TABLE synthetic_items (id INTEGER PRIMARY KEY, label TEXT NOT NULL);
                 INSERT INTO synthetic_items (label) VALUES ('kinetic-editorial-s01');",
            )
            .expect("create and insert synthetic row");
        }

        let raw_bytes = std::fs::read(&db_path).expect("read raw db bytes");
        assert!(!raw_bytes.starts_with(b"SQLite format 3\0"), "SQLite header should be encrypted");
        assert!(
            !String::from_utf8_lossy(&raw_bytes).contains("kinetic-editorial-s01"),
            "Plaintext payload must not appear in raw file"
        );

        {
            let conn = Connection::open(&db_path).expect("open raw handle");
            let res: Result<String, _> =
                conn.query_row("SELECT label FROM synthetic_items LIMIT 1", [], |r| r.get(0));
            assert!(res.is_err(), "Reading without key must fail");
        }

        {
            let conn = Connection::open(&db_path).expect("open handle for wrong key");
            conn.pragma_update(None, "key", "wrong-key-value")
                .expect("set wrong pragma key");
            let res: Result<String, _> =
                conn.query_row("SELECT label FROM synthetic_items LIMIT 1", [], |r| r.get(0));
            assert!(res.is_err(), "Reading with wrong key must fail");
        }

        {
            let conn = Connection::open(&db_path).expect("open handle for correct key");
            conn.pragma_update(None, "key", "me-synthetic-s01-key-256")
                .expect("set right pragma key");
            let label: String = conn
                .query_row("SELECT label FROM synthetic_items LIMIT 1", [], |r| r.get(0))
                .expect("read synthetic row with valid key");
            assert_eq!(label, "kinetic-editorial-s01");
        }

        let _ = std::fs::remove_file(&db_path);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let base_dir = app
                .path()
                .app_local_data_dir()
                .map_err(|e| format!("Failed resolving app_local_data_dir: {e}"))?;
            #[cfg(debug_assertions)]
            let me_data_dir = match std::env::var("ME_DEBUG_VAULT_DIR") {
                Ok(override_dir) if !override_dir.trim().is_empty() => {
                    std::path::PathBuf::from(override_dir)
                }
                _ => base_dir.join("learning_vault"),
            };
            #[cfg(not(debug_assertions))]
            let me_data_dir = base_dir.join("learning_vault");
            let store = Arc::new(LearningStore::new(&me_data_dir));
            let coursera_timer = coursera_timer::CourseraTimerService::new(store.clone());
            let _ = coursera_timer.recover_on_startup();
            let webview_user_data = match std::env::var("WEBVIEW2_USER_DATA_FOLDER") {
                Ok(v) if !v.trim().is_empty() => std::path::PathBuf::from(v),
                _ => base_dir.clone(),
            };
            let coursera_profile_dir = webview_user_data
                .join("EBWebView")
                .join("WV2Profile_4d452d434f5552534552412d56310001");
            let coursera_browser = Arc::new(coursera_browser::CourseraBrowserManager::new(
                coursera_profile_dir,
            ));
            let local_ai = Arc::new(LocalAiManager::default());
            // Keep custom development vaults isolated from the installed app's activity queue.
            let companion_dir = if me_data_dir == base_dir.join("learning_vault") {
                base_dir.join("coursera_companion")
            } else {
                me_data_dir.join("coursera_companion")
            };
            app.manage(AppLearningState { store, local_ai, coursera_timer, coursera_browser, companion_dir });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed = event {
                let state = window.state::<AppLearningState>();
                state.coursera_timer.flush_on_clean_exit();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_phase01_runtime_info,
            get_learning_storage_status,
            set_youtube_api_key,
            clear_youtube_api_key,
            test_youtube_api_key,
            fetch_youtube_metadata,
            create_course_with_plan,
            repair_course_with_verified_metadata,
            flag_course_repair_required,
            list_courses,
            get_course_aggregate,
            save_playback_checkpoint,
            record_watched_interval,
            get_daily_skip_budget,
            accept_intentional_skip,
            complete_learning_session,
            list_progression_outbox,
            mark_progression_outbox_applied,
            update_course_meta_or_status,
            update_session_state,
            regenerate_future_sessions,
            delete_course_atomic,
            upsert_course_content_ref,
            delete_course_content_ref,
            get_tutor_revision,
            save_tutor_revision,
            get_today_learning_overview,
            save_course_transcript_bundle,
            get_session_intelligence_bundle,
            save_exam_coverage_and_assessment,
            replace_legacy_exam,            start_or_resume_exam_attempt,
            save_exam_answer,
            submit_or_expire_exam_attempt,
            get_session_exam_overview,
            get_local_ai_runtime_report,
            probe_youtube_captions,
            recover_session_boundary_gap,
            preview_legacy_short_plan_upgrade,
            apply_legacy_short_plan_upgrade,
            discover_official_cs50_resources,
            import_cs50_lecture_srt_with_mapping,
            fetch_teaching_reference,
            cancel_local_llm_generation,
            list_links_workspace,
            list_plan_window,
            save_plan_blocks,
            delete_plan_block,
            set_plan_block_completed,
            add_plan_block_elapsed,
            reorder_saved_links,
            create_link_category,
            rename_link_category,
            delete_link_category,
            add_saved_link,
            update_saved_link,
            delete_saved_link,
            refresh_link_icon,
            open_external_link,
            sync_coursera_companion,
            coursera_daily_goal,
            coursera_goal_window,
            list_coursera_courses,
            get_coursera_course,
            create_coursera_course,
            import_coursera_curriculum,
            update_coursera_course,
            delete_coursera_course,
            upsert_coursera_module,
            delete_coursera_module,
            reorder_coursera_modules,
            upsert_coursera_lesson,
            delete_coursera_lesson,
            reorder_coursera_lessons,
            update_coursera_lesson_progress,
            confirm_coursera_schedule,
            reschedule_coursera_session,
            start_coursera_session,
            pause_coursera_session,
            resume_coursera_session,
            save_coursera_timer_checkpoint,
            finish_coursera_session,
            switch_coursera_active_lesson,
            get_coursera_active_timer_state,
            notify_coursera_system_suspend,
            notify_coursera_system_resume,
            recover_interrupted_coursera_sessions,
            extend_coursera_lesson_estimate,
            set_coursera_course_access,
            update_coursera_lesson_url,
            switch_coursera_account,
            open_or_navigate_coursera_webview,
            set_coursera_webview_bounds,
            get_coursera_webview_state,
            capture_current_coursera_lesson_url,
            close_coursera_webview,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ME. desktop application");
}
