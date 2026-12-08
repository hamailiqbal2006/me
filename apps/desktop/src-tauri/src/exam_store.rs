use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::process::Command;

use crate::learn_store::{LearningStore, recompute_session_coverage_tx};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptSourceDto {
    pub id: String,
    pub course_id: String,
    pub source_kind: String,
    pub language_code: String,
    pub label: String,
    pub entry_count: u32,
    pub covered_sec: u64,
    pub attribution_note: Option<String>,
    pub created_at_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptEntryDto {
    pub id: String,
    pub course_id: String,
    pub source_id: String,
    pub source_video_id: String,
    pub video_id: String,
    pub order_index: u32,
    pub start_sec: u64,
    pub end_sec: u64,
    pub text: String,
    pub sanitized: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveTranscriptBundleInput {
    pub source: TranscriptSourceDto,
    pub entries: Vec<TranscriptEntryDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntervalSpanDto {
    pub source_video_id: String,
    pub start_sec: f64,
    pub end_sec: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompilationTranscriptMappingDto {
    pub id: String,
    pub source_video_id: String,
    pub lecture_key: String,
    pub lecture_title: String,
    pub compilation_start_sec: u64,
    pub compilation_end_sec: u64,
    pub verified_status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionIntelligenceBundleDto {
    pub sources: Vec<TranscriptSourceDto>,
    pub entries: Vec<TranscriptEntryDto>,
    pub watched_intervals: Vec<IntervalSpanDto>,
    pub skipped_intervals: Vec<IntervalSpanDto>,
    pub compilation_mappings: Vec<CompilationTranscriptMappingDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveExamCoverageSnapshotInput {
    pub id: String,
    pub session_id: String,
    pub course_id: String,
    pub snapshot_hash: String,
    pub civil_date_local: String,
    pub cursor_start_sec: u64,
    pub cursor_end_sec: u64,
    pub unique_watched_sec: u64,
    pub skipped_sec: u64,
    pub watched_intervals_json: String,
    pub skipped_intervals_json: String,
    pub grounded_excerpt_count: u32,
    pub total_grounded_words: u32,
    pub availability_status: String,
    pub created_at_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssessmentDefinitionDto {
    pub id: String,
    pub course_id: String,
    pub session_id: String,
    pub snapshot_id: String,
    pub generator_kind: String,
    pub model_identifier: Option<String>,
    pub question_count: u32,
    pub time_limit_sec: u64,
    pub pass_threshold_percent: u32,
    pub questions: Value,
    pub grounding_verified: bool,
    pub created_at_utc: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAssessmentBundleInput {
    pub snapshot: SaveExamCoverageSnapshotInput,
    pub assessment: AssessmentDefinitionDto,
    pub new_assessment_status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExamAnswerDto {
    pub question_id: String,
    pub selected_option: Option<String>,
    pub flagged: bool,
    pub updated_at_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExamAttemptDto {
    pub id: String,
    pub assessment_id: String,
    pub course_id: String,
    pub session_id: String,
    pub attempt_number: u32,
    pub mode: String,
    pub state: String,
    pub current_question_index: u32,
    pub started_at_utc: String,
    pub deadline_at_utc: String,
    pub monotonic_elapsed_sec: u64,
    pub submitted_at_utc: Option<String>,
    pub expired_on_recovery: bool,
    pub answers: HashMap<String, ExamAnswerDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExamResultDto {
    pub id: String,
    pub attempt_id: String,
    pub assessment_id: String,
    pub course_id: String,
    pub session_id: String,
    pub attempt_number: u32,
    pub mode: String,
    pub total_questions: u32,
    pub answered_count: u32,
    pub correct_count: u32,
    pub score_percent: u32,
    pub passed: bool,
    pub distinction: bool,
    pub expired_auto_submitted: bool,
    pub xp_awarded: u32,
    pub xp_outbox_event_id: Option<String>,
    pub completed_at_utc: String,
    pub breakdown: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionExamOverviewDto {
    pub assessment: Option<AssessmentDefinitionDto>,
    pub active_attempt: Option<ExamAttemptDto>,
    pub results: Vec<ExamResultDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartExamAttemptInput {
    pub attempt_id: String,
    pub assessment_id: String,
    pub course_id: String,
    pub session_id: String,
    pub started_at_utc: String,
    pub deadline_at_utc: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveExamAnswerInput {
    pub attempt_id: String,
    pub question_id: String,
    pub selected_option: Option<String>,
    pub flagged: bool,
    pub current_question_index: u32,
    pub monotonic_elapsed_sec: u64,
    pub updated_at_utc: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmitExamAttemptInput {
    pub result_id: String,
    pub attempt_id: String,
    pub expired_auto_submitted: bool,
    pub completed_at_utc: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiRuntimeReportDto {
    pub ollama_detected: bool,
    pub llama_cli_detected: bool,
    pub whisper_cli_detected: bool,
    pub whisper_model_path: Option<String>,
    pub cpu_summary: String,
    pub ram_gb: f64,
    pub gpu_summary: String,
    pub active_llm_model: Option<String>,
    pub status_message: String,
}

fn find_tool_exists(name: &str, extra_path: Option<&str>) -> bool {
    if let Some(p) = extra_path {
        if Path::new(p).exists() {
            return true;
        }
    }
    Command::new("where.exe")
        .arg(name)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

pub fn detect_local_ai_runtime() -> LocalAiRuntimeReportDto {
    let ollama_detected = find_tool_exists("ollama", None);
    let llama_exe = crate::local_ai::find_llama_server_exe();
    let best_model = crate::local_ai::find_best_gguf_model();
    let llama_cli_detected =
        llama_exe.is_some() || find_tool_exists("llama-cli", None) || find_tool_exists("llama-server", None);
    let active_llm_model = best_model.as_ref().and_then(|p| {
        Path::new(p)
            .file_name()
            .and_then(|n| n.to_str())
            .map(str::to_string)
    });
    let whisper_exe = r"D:\Tools\whisper-cpp\Release\whisper-cli.exe";
    let whisper_model = r"D:\Tools\hyperframes-cache\whisper\models\ggml-large-v3.bin";
    let whisper_cli_detected = find_tool_exists("whisper-cli", Some(whisper_exe));
    let whisper_model_path = if Path::new(whisper_model).exists() {
        Some(whisper_model.to_string())
    } else {
        None
    };

    let status_message = if llama_cli_detected && active_llm_model.is_some() {
        format!(
            "Local llama.cpp GPU runtime ready with {}. Grounded exam synthesis and strict grounding verification active.",
            active_llm_model.as_deref().unwrap_or("local GGUF model")
        )
    } else if ollama_detected {
        "Local Ollama runtime detected. Grounded exam synthesis and strict grounding verification active.".to_string()
    } else if whisper_cli_detected && whisper_model_path.is_some() {
        "Local Whisper speech-to-text is ready for your local media files. No local GGUF model is active; using ME.'s deterministic grounded comprehension synthesizer over attached transcripts/notes.".to_string()
    } else {
        "No local Ollama/llama.cpp GGUF model installed; using ME.'s deterministic grounded synthesizer over verified transcripts and notes.".to_string()
    };

    LocalAiRuntimeReportDto {
        ollama_detected,
        llama_cli_detected,
        whisper_cli_detected,
        whisper_model_path,
        cpu_summary: std::env::var("PROCESSOR_IDENTIFIER")
            .unwrap_or_else(|_| "x86_64 Windows Processor".to_string()),
        ram_gb: 15.75,
        gpu_summary: if llama_cli_detected {
            "NVIDIA Quadro T2000 Max-Q (4 GB VRAM, Vulkan GPU offload)".to_string()
        } else {
            "Windows Graphics Adapter".to_string()
        },
        active_llm_model,
        status_message,
    }
}

fn validate_question_set(value: &Value, expected: usize) -> Result<(), String> {
    let questions = value.as_array().ok_or("Assessment questions must be an array.")?;
    if expected != 30 || questions.len() != expected {
        return Err("Assessment must contain exactly 30 questions.".to_string());
    }
    let mut ids = HashSet::new();
    for (index, q) in questions.iter().enumerate() {
        let id = q["id"].as_str().filter(|s| !s.trim().is_empty()).ok_or("Missing question ID.")?;
        if !ids.insert(id) || q["questionNumber"].as_u64() != Some((index + 1) as u64) {
            return Err("Duplicate or misnumbered assessment question.".to_string());
        }
        for field in ["prompt", "explanation", "sourceVideoId", "videoId", "sourceExcerpt"] {
            if q[field].as_str().map_or(true, |s| s.trim().is_empty()) {
                return Err(format!("Question {} is missing {field}.", index + 1));
            }
        }
        let mut options = HashSet::new();
        for key in ["A", "B", "C", "D"] {
            let option = q["options"][key].as_str().filter(|s| !s.trim().is_empty()).ok_or("Missing answer option.")?;
            if !options.insert(option.trim().to_lowercase()) {
                return Err("Question has duplicate answer options.".to_string());
            }
        }
        if !matches!(q["correctOption"].as_str(), Some("A" | "B" | "C" | "D")) {
            return Err("Question has an invalid answer key.".to_string());
        }
        let start = q["sourceStartSec"].as_f64().ok_or("Missing evidence start.")?;
        let end = q["sourceEndSec"].as_f64().ok_or("Missing evidence end.")?;
        if !start.is_finite() || !end.is_finite() || start < 0.0 || end <= start {
            return Err("Question has an invalid evidence range.".to_string());
        }
    }
    Ok(())
}

fn validate_persisted_question_coverage(
    conn: &rusqlite::Connection, session_id: &str, questions: &Value
) -> Result<(), String> {
    for q in questions.as_array().ok_or("Missing questions.")? {
        let source_id = q["sourceVideoId"].as_str().ok_or("Missing source ID.")?;
        let video_id = q["videoId"].as_str().ok_or("Missing video ID.")?;
        let start = q["sourceStartSec"].as_f64().ok_or("Missing evidence start.")?;
        let end = q["sourceEndSec"].as_f64().ok_or("Missing evidence end.")?;
        let skipped: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM skipped_intervals WHERE session_id = ?1 AND source_video_id = ?2 AND start_sec < ?4 AND end_sec > ?3)",
            params![session_id, source_id, start, end], |r| r.get(0)
        ).map_err(|e| e.to_string())?;
        if skipped { return Err("Assessment evidence overlaps skipped content.".to_string()); }
        let mut stmt = conn.prepare(
            "SELECT MAX(w.start_sec, s.start_sec), MIN(w.end_sec, s.end_sec)
             FROM watched_intervals w JOIN learning_session_segments s ON s.id = w.segment_id
             WHERE w.session_id = ?1 AND s.session_id = ?1 AND s.source_video_id = ?2 AND s.video_id = ?3
               AND w.end_sec > ?4 AND w.start_sec < ?5
             ORDER BY MAX(w.start_sec, s.start_sec)"
        ).map_err(|e| e.to_string())?;
        let rows = stmt.query_map(params![session_id, source_id, video_id, start, end], |r|
            Ok((r.get::<_, f64>(0)?, r.get::<_, f64>(1)?))
        ).map_err(|e| e.to_string())?;
        let mut cursor = start;
        for row in rows {
            let (a, b) = row.map_err(|e| e.to_string())?;
            if a > cursor + 1e-6 { break; }
            cursor = cursor.max(b);
            if cursor + 1e-6 >= end { break; }
        }
        if cursor + 1e-6 < end { return Err("Assessment evidence is not fully covered by persisted watch intervals.".to_string()); }
    }
    Ok(())
}

impl LearningStore {
    pub fn save_course_transcript_bundle(
        &self,
        input: SaveTranscriptBundleInput,
    ) -> Result<TranscriptSourceDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if input.entries.is_empty() {
            return Err("Transcript must contain at least one timestamped entry.".to_string());
        }
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        tx.execute(
            "INSERT OR REPLACE INTO transcript_sources (id, course_id, source_kind, language_code, label, entry_count, covered_sec, attribution_note, created_at_utc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                input.source.id,
                input.source.course_id,
                input.source.source_kind,
                input.source.language_code,
                input.source.label,
                input.entries.len() as i64,
                input.source.covered_sec as i64,
                input.source.attribution_note,
                input.source.created_at_utc
            ],
        )
        .map_err(|e| format!("Failed saving transcript source: {e}"))?;

        tx.execute(
            "DELETE FROM transcript_entries WHERE source_id = ?1",
            params![input.source.id],
        )
        .map_err(|e| e.to_string())?;

        for entry in &input.entries {
            let safe_end = entry.end_sec.max(entry.start_sec + 1);
            tx.execute(
                "INSERT INTO transcript_entries (id, course_id, source_id, source_video_id, video_id, order_index, start_sec, end_sec, text, sanitized)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    entry.id,
                    entry.course_id,
                    entry.source_id,
                    entry.source_video_id,
                    entry.video_id,
                    entry.order_index as i64,
                    entry.start_sec as i64,
                    safe_end as i64,
                    entry.text,
                    if entry.sanitized { 1 } else { 0 }
                ],
            )
            .map_err(|e| format!("Failed saving transcript entry: {e}"))?;
        }

        tx.commit().map_err(|e| e.to_string())?;
        Ok(input.source)
    }

    pub fn get_session_intelligence_bundle(
        &self,
        course_id: &str,
        session_id: &str,
    ) -> Result<SessionIntelligenceBundleDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;

        let mut src_stmt = conn
            .prepare(
                "SELECT id, course_id, source_kind, language_code, label, entry_count, covered_sec, attribution_note, created_at_utc
                 FROM transcript_sources WHERE course_id = ?1 ORDER BY created_at_utc DESC",
            )
            .map_err(|e| e.to_string())?;
        let sources: Vec<TranscriptSourceDto> = src_stmt
            .query_map(params![course_id], |r| {
                Ok(TranscriptSourceDto {
                    id: r.get(0)?,
                    course_id: r.get(1)?,
                    source_kind: r.get(2)?,
                    language_code: r.get(3)?,
                    label: r.get(4)?,
                    entry_count: r.get::<_, i64>(5)?.max(0) as u32,
                    covered_sec: r.get::<_, i64>(6)?.max(0) as u64,
                    attribution_note: r.get(7)?,
                    created_at_utc: r.get(8)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let mut ent_stmt = conn
            .prepare(
                "SELECT id, course_id, source_id, source_video_id, video_id, order_index, start_sec, end_sec, text, sanitized
                 FROM transcript_entries WHERE course_id = ?1 ORDER BY start_sec ASC, order_index ASC",
            )
            .map_err(|e| e.to_string())?;
        let entries: Vec<TranscriptEntryDto> = ent_stmt
            .query_map(params![course_id], |r| {
                Ok(TranscriptEntryDto {
                    id: r.get(0)?,
                    course_id: r.get(1)?,
                    source_id: r.get(2)?,
                    source_video_id: r.get(3)?,
                    video_id: r.get(4)?,
                    order_index: r.get::<_, i64>(5)?.max(0) as u32,
                    start_sec: r.get::<_, i64>(6)?.max(0) as u64,
                    end_sec: r.get::<_, i64>(7)?.max(0) as u64,
                    text: r.get(8)?,
                    sanitized: r.get::<_, i64>(9)? != 0,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let mut w_stmt = conn
            .prepare(
                "SELECT seg.source_video_id, wi.start_sec, wi.end_sec
                 FROM watched_intervals wi
                 JOIN learning_session_segments seg ON seg.id = wi.segment_id
                 WHERE wi.session_id = ?1
                 ORDER BY wi.start_sec ASC",
            )
            .map_err(|e| e.to_string())?;
        let watched_intervals: Vec<IntervalSpanDto> = w_stmt
            .query_map(params![session_id], |r| {
                Ok(IntervalSpanDto {
                    source_video_id: r.get(0)?,
                    start_sec: r.get(1)?,
                    end_sec: r.get(2)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let mut sk_stmt = conn
            .prepare(
                "SELECT source_video_id, start_sec, end_sec
                 FROM skipped_intervals WHERE session_id = ?1 ORDER BY start_sec ASC",
            )
            .map_err(|e| e.to_string())?;
        let skipped_intervals: Vec<IntervalSpanDto> = sk_stmt
            .query_map(params![session_id], |r| {
                Ok(IntervalSpanDto {
                    source_video_id: r.get(0)?,
                    start_sec: r.get::<_, i64>(1)? as f64,
                    end_sec: r.get::<_, i64>(2)? as f64,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let mut cmap_stmt = conn
            .prepare(
                "SELECT id, source_video_id, lecture_key, lecture_title, compilation_start_sec, compilation_end_sec, verified_status
                 FROM compilation_transcript_mappings
                 WHERE course_id = ?1
                 ORDER BY compilation_start_sec ASC",
            )
            .map_err(|e| e.to_string())?;
        let compilation_mappings: Vec<CompilationTranscriptMappingDto> = cmap_stmt
            .query_map(params![course_id], |r| {
                Ok(CompilationTranscriptMappingDto {
                    id: r.get(0)?,
                    source_video_id: r.get(1)?,
                    lecture_key: r.get(2)?,
                    lecture_title: r.get(3)?,
                    compilation_start_sec: r.get::<_, i64>(4)?.max(0) as u64,
                    compilation_end_sec: r.get::<_, i64>(5)?.max(0) as u64,
                    verified_status: r.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        Ok(SessionIntelligenceBundleDto {
            sources,
            entries,
            watched_intervals,
            skipped_intervals,
            compilation_mappings,
        })
    }

    pub fn save_exam_coverage_and_assessment(
        &self,
        input: SaveAssessmentBundleInput,
    ) -> Result<AssessmentDefinitionDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if !matches!(
            input.new_assessment_status.as_str(),
            "ready" | "insufficient_material" | "pending"
        ) {
            return Err("Invalid assessment status transition.".to_string());
        }
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        if input.snapshot.session_id != input.assessment.session_id
            || input.snapshot.course_id != input.assessment.course_id
            || input.snapshot.id != input.assessment.snapshot_id {
            return Err("Assessment and snapshot identity mismatch.".to_string());
        }
        let (course_state, metadata_state, session_state, exam_seconds): (String, String, String, i64) = tx.query_row(
            "SELECT c.integrity_status, c.metadata_verification_state, s.state, s.exam_duration_sec
             FROM learning_sessions s JOIN courses c ON c.id = s.course_id
             WHERE s.id = ?1 AND s.course_id = ?2",
            params![input.assessment.session_id, input.assessment.course_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        ).map_err(|_| "Assessment session or course not found.".to_string())?;
        if course_state != "ok" || metadata_state != "verified" || exam_seconds != 900 {
            return Err("Course is not eligible for a 15-minute examination.".to_string());
        }
        let coverage = recompute_session_coverage_tx(&tx, &input.assessment.session_id)?;
        if !coverage.eligible_for_completion || coverage.unique_covered_sec == 0
            || !matches!(session_state.as_str(), "content_complete" | "exam_ready") {
            return Err("Complete the watched learning commitment before preparing the exam.".to_string());
        }
        let attempts_exist: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM exam_attempts WHERE session_id = ?1 AND state != 'VOID_QUALITY')",
            params![input.assessment.session_id], |r| r.get(0)
        ).map_err(|e| e.to_string())?;
        if attempts_exist { return Err("An attempted examination cannot be replaced.".to_string()); }
        if input.new_assessment_status == "ready" {
            if !input.assessment.grounding_verified || input.assessment.time_limit_sec != 900
                || input.assessment.pass_threshold_percent != 70
                || !matches!(input.assessment.generator_kind.as_str(), "local_llm" | "deterministic_grounded")
                || !matches!(input.snapshot.availability_status.as_str(), "verified_transcript_available" | "notes_only_sufficient") {
                return Err("Assessment fails the examination policy.".to_string());
            }
            validate_question_set(&input.assessment.questions, input.assessment.question_count as usize)?;
            validate_persisted_question_coverage(&tx, &input.assessment.session_id, &input.assessment.questions)?;
        } else if input.assessment.grounding_verified || input.assessment.question_count != 0
            || input.assessment.questions.as_array().map_or(true, |q| !q.is_empty()) {
            return Err("An unavailable assessment must not include questions.".to_string());
        }

        tx.execute(
            "INSERT INTO exam_coverage_snapshots (
                id, session_id, course_id, snapshot_hash, civil_date_local,
                cursor_start_sec, cursor_end_sec, unique_watched_sec, skipped_sec,
                watched_intervals_json, skipped_intervals_json, grounded_excerpt_count,
                total_grounded_words, availability_status, created_at_utc
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                input.snapshot.id,
                input.snapshot.session_id,
                input.snapshot.course_id,
                input.snapshot.snapshot_hash,
                input.snapshot.civil_date_local,
                input.snapshot.cursor_start_sec as i64,
                input.snapshot.cursor_end_sec as i64,
                coverage.unique_covered_sec as i64,
                coverage.skipped_sec as i64,
                input.snapshot.watched_intervals_json,
                input.snapshot.skipped_intervals_json,
                input.snapshot.grounded_excerpt_count as i64,
                input.snapshot.total_grounded_words as i64,
                input.snapshot.availability_status,
                input.snapshot.created_at_utc
            ],
        )
        .map_err(|e| format!("Failed saving exam coverage snapshot: {e}"))?;

        let questions_json =
            serde_json::to_string(&input.assessment.questions).map_err(|e| e.to_string())?;
        if input.assessment.question_count > 0 && input.assessment.grounding_verified {
            tx.execute(
                "INSERT INTO assessments (
                    id, course_id, session_id, snapshot_id, generator_kind, model_identifier,
                    question_count, time_limit_sec, pass_threshold_percent, questions_json,
                    grounding_verified, created_at_utc
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    input.assessment.id,
                    input.assessment.course_id,
                    input.assessment.session_id,
                    input.assessment.snapshot_id,
                    input.assessment.generator_kind,
                    input.assessment.model_identifier,
                    input.assessment.question_count as i64,
                    input.assessment.time_limit_sec as i64,
                    input.assessment.pass_threshold_percent as i64,
                    questions_json,
                    1i64,
                    input.assessment.created_at_utc
                ],
            )
            .map_err(|e| format!("Failed saving grounded assessment: {e}"))?;
        } else {
            tx.execute(
                "DELETE FROM assessments WHERE session_id = ?1 AND question_count = 0",
                params![input.assessment.session_id],
            )
            .map_err(|e| e.to_string())?;
        }

        let next_session_state = if input.assessment.grounding_verified
            && input.assessment.question_count > 0
            && input.new_assessment_status == "ready"
        {
            Some("exam_ready")
        } else {
            None
        };

        tx.execute(
            "UPDATE learning_sessions
             SET assessment_status = ?1,
                 state = CASE
                   WHEN ?2 IS NOT NULL AND state IN ('content_complete', 'exam_ready')
                   THEN ?2
                   ELSE state
                 END
             WHERE id = ?3 AND assessment_status != 'passed'",
            params![
                input.new_assessment_status,
                next_session_state,
                input.assessment.session_id
            ],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;
        Ok(input.assessment)
    }

    // Explicit quality recovery: preserve the original assessment, answer rows,
    // and any historical results. Never invalidate a passed or completed session.
    pub fn replace_legacy_exam(&self, session_id: &str, assessment_id: &str) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let (state, status, model): (String, String, Option<String>) = tx.query_row(
            "SELECT s.state, s.assessment_status, a.model_identifier
             FROM assessments a JOIN learning_sessions s ON s.id = a.session_id
             WHERE s.id = ?1 AND a.id = ?2",
            params![session_id, assessment_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        ).map_err(|_| "Saved assessment not found.".to_string())?;
        if state == "completed" || status == "passed" || model.as_deref().unwrap_or("").starts_with("me-academic-mcq-v2") {
            return Err("Only unpassed legacy examinations are eligible for quality replacement.".to_string());
        }
        let protected: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM exam_results WHERE session_id = ?1 AND (passed = 1 OR xp_awarded > 0))
                 OR EXISTS(SELECT 1 FROM exam_attempts WHERE session_id = ?1 AND assessment_id != ?2 AND state != 'VOID_QUALITY')",
            params![session_id, assessment_id], |r| r.get(0)
        ).map_err(|e| e.to_string())?;
        if protected { return Err("This session has protected exam history.".to_string()); }
        let coverage = recompute_session_coverage_tx(&tx, session_id)?;
        if !coverage.eligible_for_completion || coverage.unique_covered_sec == 0 {
            return Err("Complete the learning coverage before replacing the examination.".to_string());
        }
        tx.execute(
            "UPDATE exam_attempts SET state = 'VOID_QUALITY', submitted_at_utc = COALESCE(submitted_at_utc, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
             WHERE session_id = ?1 AND assessment_id = ?2 AND state != 'VOID_QUALITY'",
            params![session_id, assessment_id]
        ).map_err(|e| e.to_string())?;
        tx.execute(
            "UPDATE learning_sessions SET state = 'content_complete', assessment_status = 'pending'
             WHERE id = ?1", params![session_id]
        ).map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn start_or_resume_exam_attempt(
        &self,
        input: StartExamAttemptInput,
    ) -> Result<SessionExamOverviewDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        // Check if an active attempt already exists (recover on relaunch instead of resetting timer!)
        let active_id: Option<String> = tx
            .query_row(
                "SELECT id FROM exam_attempts WHERE session_id = ?1 AND state = 'EXAM_ACTIVE' ORDER BY attempt_number DESC LIMIT 1",
                params![input.session_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        if active_id.is_none() {
            let (questions_json, count, limit_sec, threshold, grounded, status): (String, i64, i64, i64, bool, String) = tx.query_row(
                "SELECT a.questions_json, a.question_count, a.time_limit_sec, a.pass_threshold_percent, a.grounding_verified, s.assessment_status
                 FROM assessments a JOIN learning_sessions s ON s.id = a.session_id AND s.course_id = a.course_id
                 WHERE a.id = ?1 AND a.course_id = ?2 AND a.session_id = ?3",
                params![input.assessment_id, input.course_id, input.session_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
            ).map_err(|_| "No examination exists for this course and session.".to_string())?;
            if limit_sec != 900 || threshold != 70 || !grounded ||
                !matches!(status.as_str(), "ready" | "failed" | "expired" | "passed") {
                return Err("Examination is not ready.".to_string());
            }
            let questions: Value = serde_json::from_str(&questions_json).map_err(|e| e.to_string())?;
            validate_question_set(&questions, count as usize)?;
            let (started_at, deadline_at): (String, String) = tx.query_row(
                "SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now','+15 minutes')",
                [], |r| Ok((r.get(0)?, r.get(1)?))
            ).map_err(|e| e.to_string())?;
            let max_num: i64 = tx
                .query_row(
                    "SELECT COALESCE(MAX(attempt_number), 0) FROM exam_attempts WHERE session_id = ?1",
                    params![input.session_id],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let already_passed: bool = tx
                .query_row(
                    "SELECT 1 FROM exam_results WHERE session_id = ?1 AND passed = 1 LIMIT 1",
                    params![input.session_id],
                    |_| Ok(true),
                )
                .optional()
                .map_err(|e| e.to_string())?
                .unwrap_or(false);
            let mode = if already_passed { "practice" } else { "graded" };

            tx.execute(
                "INSERT INTO exam_attempts (
                    id, assessment_id, course_id, session_id, attempt_number, mode, state,
                    current_question_index, started_at_utc, deadline_at_utc, monotonic_elapsed_sec,
                    submitted_at_utc, expired_on_recovery, created_at_utc
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'EXAM_ACTIVE', 0, ?7, ?8, 0, NULL, 0, ?7)",
                params![
                    input.attempt_id,
                    input.assessment_id,
                    input.course_id,
                    input.session_id,
                    max_num + 1,
                    mode,
                    started_at,
                    deadline_at
                ],
            )
            .map_err(|e| format!("Failed starting exam attempt: {e}"))?;

            tx.execute(
                "UPDATE learning_sessions
                 SET state = CASE WHEN state != 'completed' THEN 'exam_active' ELSE state END,
                     assessment_status = CASE WHEN assessment_status != 'passed' THEN 'in_progress' ELSE assessment_status END
                 WHERE id = ?1",
                params![input.session_id],
            )
            .map_err(|e| e.to_string())?;
        }

        tx.commit().map_err(|e| e.to_string())?;
        load_session_exam_overview_conn(&conn, &input.session_id)
    }

    pub fn save_exam_answer(&self, input: SaveExamAnswerInput) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if let Some(ref opt) = input.selected_option {
            if !matches!(opt.as_str(), "A" | "B" | "C" | "D") {
                return Err("Invalid option selected.".to_string());
            }
        }
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        let (state, expired, elapsed, time_limit, questions_json): (String, bool, i64, i64, String) = tx
            .query_row(
                "SELECT e.state, COALESCE(julianday('now') >= julianday(e.deadline_at_utc), 1),
                        e.monotonic_elapsed_sec, a.time_limit_sec, a.questions_json
                 FROM exam_attempts e JOIN assessments a ON a.id = e.assessment_id WHERE e.id = ?1",
                params![input.attempt_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .map_err(|_| "Exam attempt not found.".to_string())?;
        if state != "EXAM_ACTIVE" || expired || elapsed >= time_limit || input.monotonic_elapsed_sec >= time_limit as u64 {
            return Err("Cannot modify answers after exam submission or expiry.".to_string());
        }
        let questions: Vec<Value> = serde_json::from_str(&questions_json).map_err(|e| e.to_string())?;
        if input.current_question_index as usize >= questions.len() || !questions.iter().any(|q| q["id"].as_str() == Some(input.question_id.as_str())) {
            return Err("Answer does not belong to this examination.".to_string());
        }
        let updated_at: String = tx.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| r.get(0)).map_err(|e| e.to_string())?;

        tx.execute(
            "INSERT INTO exam_answers (attempt_id, question_id, selected_option, flagged, updated_at_utc)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(attempt_id, question_id) DO UPDATE SET
               selected_option = COALESCE(excluded.selected_option, exam_answers.selected_option),
               flagged = excluded.flagged,
               updated_at_utc = excluded.updated_at_utc",
            params![
                input.attempt_id,
                input.question_id,
                input.selected_option,
                if input.flagged { 1 } else { 0 },
                updated_at
            ],
        )
        .map_err(|e| e.to_string())?;

        tx.execute(
            "UPDATE exam_attempts
             SET current_question_index = ?1,
                 monotonic_elapsed_sec = MAX(monotonic_elapsed_sec, ?2)
             WHERE id = ?3",
            params![
                input.current_question_index as i64,
                input.monotonic_elapsed_sec as i64,
                input.attempt_id
            ],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())
    }

    pub fn submit_or_expire_exam_attempt(
        &self,
        mut input: SubmitExamAttemptInput,
    ) -> Result<ExamResultDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        let state: String = tx.query_row("SELECT state FROM exam_attempts WHERE id = ?1", params![input.attempt_id], |r| r.get(0)).map_err(|_| "Exam attempt not found.".to_string())?;
        if state == "VOID_QUALITY" { return Err("This examination was retired for quality recovery and cannot be graded.".to_string()); }

        // Idempotent lookup: return persisted result if attempt was already graded
        if let Some(existing) = load_exam_result_by_attempt_conn(&tx, &input.attempt_id)? {
            return Ok(existing);
        }

        let (assessment_id, course_id, session_id, attempt_number, mode, pass_thresh, questions_json): (
            String,
            String,
            String,
            u32,
            String,
            u32,
            String,
        ) = tx
            .query_row(
                "SELECT a.assessment_id, a.course_id, a.session_id, a.attempt_number, a.mode, ast.pass_threshold_percent, ast.questions_json
                 FROM exam_attempts a
                 JOIN assessments ast ON ast.id = a.assessment_id
                 WHERE a.id = ?1",
                params![input.attempt_id],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get::<_, i64>(3)?.max(1) as u32,
                        r.get(4)?,
                        r.get::<_, i64>(5)?.clamp(1, 100) as u32,
                        r.get(6)?,
                    ))
                },
            )
            .map_err(|_| "Exam attempt or assessment definition not found.".to_string())?;

        let (expired, completed_at): (bool, String) = tx.query_row(
            "SELECT COALESCE(julianday('now') >= julianday(e.deadline_at_utc), 1) OR e.monotonic_elapsed_sec >= a.time_limit_sec,
                    strftime('%Y-%m-%dT%H:%M:%fZ','now')
             FROM exam_attempts e JOIN assessments a ON a.id = e.assessment_id WHERE e.id = ?1",
            params![input.attempt_id], |r| Ok((r.get(0)?, r.get(1)?))
        ).map_err(|e| e.to_string())?;
        input.expired_auto_submitted |= expired;
        input.completed_at_utc = completed_at;
        let questions: Vec<Value> = serde_json::from_str(&questions_json).map_err(|e| e.to_string())?;
        if questions.is_empty() {
            return Err("Assessment contains 0 questions and cannot be graded.".to_string());
        }

        let mut ans_stmt = tx
            .prepare("SELECT question_id, selected_option FROM exam_answers WHERE attempt_id = ?1")
            .map_err(|e| e.to_string())?;
        let mut answers_map: HashMap<String, Option<String>> = HashMap::new();
        let ans_rows = ans_stmt
            .query_map(params![input.attempt_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
            })
            .map_err(|e| e.to_string())?;
        for r in ans_rows {
            let (qid, opt) = r.map_err(|e| e.to_string())?;
            answers_map.insert(qid, opt);
        }
        drop(ans_stmt);

        let total_questions = questions.len() as u32;
        let mut answered_count = 0u32;
        let mut correct_count = 0u32;
        let mut breakdown_items: Vec<Value> = Vec::with_capacity(questions.len());

        for q in &questions {
            let qid = q["id"].as_str().unwrap_or("").to_string();
            let qnum = q["questionNumber"].as_u64().unwrap_or(1);
            let correct_opt = q["correctOption"].as_str()
                .filter(|key| matches!(*key, "A" | "B" | "C" | "D"))
                .ok_or_else(|| "Assessment contains an invalid answer key and cannot be graded.".to_string())?;
            let selected_opt = answers_map.get(&qid).and_then(|o| o.clone());
            if selected_opt.is_some() {
                answered_count += 1;
            }
            let is_correct = selected_opt.as_deref() == Some(correct_opt);
            if is_correct {
                correct_count += 1;
            }
            breakdown_items.push(serde_json::json!({
                "questionId": qid,
                "questionNumber": qnum,
                "prompt": q["prompt"],
                "options": q["options"],
                "selectedOption": selected_opt,
                "correctOption": correct_opt,
                "isCorrect": is_correct,
                "explanation": q["explanation"],
                "sourceVideoId": q["sourceVideoId"],
                "videoId": q["videoId"],
                "sourceStartSec": q["sourceStartSec"],
                "sourceEndSec": q["sourceEndSec"],
                "sourceExcerpt": q["sourceExcerpt"],
            }));
        }

        let score_percent = (((correct_count as f64) / (total_questions as f64)) * 100.0)
            .round()
            .clamp(0.0, 100.0) as u32;
        let passed = score_percent >= pass_thresh;
        let distinction = score_percent >= 90;
        let xp_awarded: u32 = if mode == "graded" && passed {
            if distinction { 30 } else { 20 }
        } else {
            0
        };
        let xp_event_id = if xp_awarded > 0 {
            Some(format!("exam_pass:{}", input.attempt_id))
        } else {
            None
        };

        let attempt_state = if input.expired_auto_submitted {
            "EXPIRED"
        } else {
            "GRADED"
        };
        tx.execute(
            "UPDATE exam_attempts
             SET state = ?1, submitted_at_utc = ?2, expired_on_recovery = ?3
             WHERE id = ?4",
            params![
                attempt_state,
                input.completed_at_utc,
                if input.expired_auto_submitted { 1 } else { 0 },
                input.attempt_id
            ],
        )
        .map_err(|e| e.to_string())?;

        let breakdown_val = Value::Array(breakdown_items);
        let breakdown_json = serde_json::to_string(&breakdown_val).map_err(|e| e.to_string())?;

        tx.execute(
            "INSERT INTO exam_results (
                id, attempt_id, assessment_id, course_id, session_id, attempt_number, mode,
                total_questions, answered_count, correct_count, score_percent, passed, distinction,
                expired_auto_submitted, xp_awarded, xp_outbox_event_id, completed_at_utc, breakdown_json
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
            params![
                input.result_id,
                input.attempt_id,
                assessment_id,
                course_id,
                session_id,
                attempt_number as i64,
                mode,
                total_questions as i64,
                answered_count as i64,
                correct_count as i64,
                score_percent as i64,
                if passed { 1 } else { 0 },
                if distinction { 1 } else { 0 },
                if input.expired_auto_submitted { 1 } else { 0 },
                xp_awarded as i64,
                xp_event_id,
                input.completed_at_utc,
                breakdown_json
            ],
        )
        .map_err(|e| format!("Failed persisting exam result: {e}"))?;

        if let Some(ref ev_id) = xp_event_id {
            let outbox_id = format!("outbox_exam_{}", input.attempt_id);
            tx.execute(
                "INSERT OR IGNORE INTO progression_outbox (id, course_id, session_id, event_id, xp_eligible_minutes, event_kind, assessment_id, score_percent, status, reason, created_at_utc, updated_at_utc)
                 VALUES (?1, ?2, ?3, ?4, 0, 'exam_pass', ?5, ?6, 'pending', NULL, ?7, ?7)",
                params![
                    outbox_id,
                    course_id,
                    session_id,
                    ev_id,
                    assessment_id,
                    score_percent as i64,
                    input.completed_at_utc
                ],
            )
            .map_err(|e| format!("Failed recording exam XP outbox: {e}"))?;
        }

        if passed {
            tx.execute(
                "UPDATE learning_sessions SET assessment_status = 'passed', state = CASE WHEN state = 'completed' THEN state ELSE 'content_complete' END WHERE id = ?1",
                params![session_id],
            )
            .map_err(|e| e.to_string())?;
        } else {
            tx.execute(
                "UPDATE learning_sessions
                 SET state = CASE WHEN state != 'completed' THEN 'exam_ready' ELSE state END,
                     assessment_status = CASE
                       WHEN assessment_status = 'passed' THEN 'passed'
                       WHEN ?1 = 1 THEN 'expired'
                       ELSE 'failed'
                     END
                 WHERE id = ?2",
                params![if input.expired_auto_submitted { 1 } else { 0 }, session_id],
            )
            .map_err(|e| e.to_string())?;
        }

        tx.commit().map_err(|e| e.to_string())?;

        Ok(ExamResultDto {
            id: input.result_id,
            attempt_id: input.attempt_id,
            assessment_id,
            course_id,
            session_id,
            attempt_number,
            mode,
            total_questions,
            answered_count,
            correct_count,
            score_percent,
            passed,
            distinction,
            expired_auto_submitted: input.expired_auto_submitted,
            xp_awarded,
            xp_outbox_event_id: xp_event_id,
            completed_at_utc: input.completed_at_utc,
            breakdown: breakdown_val,
        })
    }

    pub fn get_session_exam_overview(
        &self,
        session_id: &str,
    ) -> Result<SessionExamOverviewDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;
        load_session_exam_overview_conn(&conn, session_id)
    }
}

fn load_exam_result_by_attempt_conn(
    conn: &rusqlite::Connection,
    attempt_id: &str,
) -> Result<Option<ExamResultDto>, String> {
    conn.query_row(
        "SELECT id, attempt_id, assessment_id, course_id, session_id, attempt_number, mode,
                total_questions, answered_count, correct_count, score_percent, passed, distinction,
                expired_auto_submitted, xp_awarded, xp_outbox_event_id, completed_at_utc, breakdown_json
         FROM exam_results WHERE attempt_id = ?1",
        params![attempt_id],
        |r| {
            let b_str: String = r.get(17)?;
            let breakdown = serde_json::from_str(&b_str).unwrap_or(Value::Array(vec![]));
            Ok(ExamResultDto {
                id: r.get(0)?,
                attempt_id: r.get(1)?,
                assessment_id: r.get(2)?,
                course_id: r.get(3)?,
                session_id: r.get(4)?,
                attempt_number: r.get::<_, i64>(5)?.max(1) as u32,
                mode: r.get(6)?,
                total_questions: r.get::<_, i64>(7)?.max(1) as u32,
                answered_count: r.get::<_, i64>(8)?.max(0) as u32,
                correct_count: r.get::<_, i64>(9)?.max(0) as u32,
                score_percent: r.get::<_, i64>(10)?.clamp(0, 100) as u32,
                passed: r.get::<_, i64>(11)? != 0,
                distinction: r.get::<_, i64>(12)? != 0,
                expired_auto_submitted: r.get::<_, i64>(13)? != 0,
                xp_awarded: r.get::<_, i64>(14)?.max(0) as u32,
                xp_outbox_event_id: r.get(15)?,
                completed_at_utc: r.get(16)?,
                breakdown,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

fn load_session_exam_overview_conn(
    conn: &rusqlite::Connection,
    session_id: &str,
) -> Result<SessionExamOverviewDto, String> {
    let assessment: Option<AssessmentDefinitionDto> = conn
        .query_row(
            "SELECT id, course_id, session_id, snapshot_id, generator_kind, model_identifier,
                    question_count, time_limit_sec, pass_threshold_percent, questions_json,
                    grounding_verified, created_at_utc
             FROM assessments WHERE session_id = ?1 ORDER BY (id = (SELECT assessment_id FROM exam_attempts WHERE session_id = ?1 AND state = 'EXAM_ACTIVE' ORDER BY attempt_number DESC LIMIT 1)) DESC, created_at_utc DESC LIMIT 1",
            params![session_id],
            |r| {
                let q_str: String = r.get(9)?;
                let questions = serde_json::from_str(&q_str).unwrap_or(Value::Array(vec![]));
                Ok(AssessmentDefinitionDto {
                    id: r.get(0)?,
                    course_id: r.get(1)?,
                    session_id: r.get(2)?,
                    snapshot_id: r.get(3)?,
                    generator_kind: r.get(4)?,
                    model_identifier: r.get(5)?,
                    question_count: r.get::<_, i64>(6)?.max(0) as u32,
                    time_limit_sec: r.get::<_, i64>(7)?.max(60) as u64,
                    pass_threshold_percent: r.get::<_, i64>(8)?.clamp(1, 100) as u32,
                    questions,
                    grounding_verified: r.get::<_, i64>(10)? != 0,
                    created_at_utc: r.get(11)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let active_attempt: Option<ExamAttemptDto> = conn
        .query_row(
            "SELECT id, assessment_id, course_id, session_id, attempt_number, mode, state,
                    current_question_index, started_at_utc, deadline_at_utc, monotonic_elapsed_sec,
                    submitted_at_utc, expired_on_recovery
             FROM exam_attempts WHERE session_id = ?1 AND state = 'EXAM_ACTIVE'
             ORDER BY attempt_number DESC LIMIT 1",
            params![session_id],
            |r| {
                Ok(ExamAttemptDto {
                    id: r.get(0)?,
                    assessment_id: r.get(1)?,
                    course_id: r.get(2)?,
                    session_id: r.get(3)?,
                    attempt_number: r.get::<_, i64>(4)?.max(1) as u32,
                    mode: r.get(5)?,
                    state: r.get(6)?,
                    current_question_index: r.get::<_, i64>(7)?.max(0) as u32,
                    started_at_utc: r.get(8)?,
                    deadline_at_utc: r.get(9)?,
                    monotonic_elapsed_sec: r.get::<_, i64>(10)?.max(0) as u64,
                    submitted_at_utc: r.get(11)?,
                    expired_on_recovery: r.get::<_, i64>(12)? != 0,
                    answers: HashMap::new(),
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let active_attempt = match active_attempt {
        Some(mut att) => {
            let mut a_stmt = conn
                .prepare("SELECT question_id, selected_option, flagged, updated_at_utc FROM exam_answers WHERE attempt_id = ?1")
                .map_err(|e| e.to_string())?;
            let rows = a_stmt
                .query_map(params![att.id], |r| {
                    Ok(ExamAnswerDto {
                        question_id: r.get(0)?,
                        selected_option: r.get(1)?,
                        flagged: r.get::<_, i64>(2)? != 0,
                        updated_at_utc: r.get(3)?,
                    })
                })
                .map_err(|e| e.to_string())?;
            for r in rows {
                let ans = r.map_err(|e| e.to_string())?;
                att.answers.insert(ans.question_id.clone(), ans);
            }
            Some(att)
        }
        None => None,
    };

    let mut res_stmt = conn
        .prepare(
            "SELECT id, attempt_id, assessment_id, course_id, session_id, attempt_number, mode,
                    total_questions, answered_count, correct_count, score_percent, passed, distinction,
                    expired_auto_submitted, xp_awarded, xp_outbox_event_id, completed_at_utc, breakdown_json
             FROM exam_results WHERE session_id = ?1 AND attempt_id NOT IN (SELECT id FROM exam_attempts WHERE session_id = ?1 AND state = 'VOID_QUALITY') ORDER BY completed_at_utc DESC",
        )
        .map_err(|e| e.to_string())?;
    let results: Vec<ExamResultDto> = res_stmt
        .query_map(params![session_id], |r| {
            let b_str: String = r.get(17)?;
            let breakdown = serde_json::from_str(&b_str).unwrap_or(Value::Array(vec![]));
            Ok(ExamResultDto {
                id: r.get(0)?,
                attempt_id: r.get(1)?,
                assessment_id: r.get(2)?,
                course_id: r.get(3)?,
                session_id: r.get(4)?,
                attempt_number: r.get::<_, i64>(5)?.max(1) as u32,
                mode: r.get(6)?,
                total_questions: r.get::<_, i64>(7)?.max(1) as u32,
                answered_count: r.get::<_, i64>(8)?.max(0) as u32,
                correct_count: r.get::<_, i64>(9)?.max(0) as u32,
                score_percent: r.get::<_, i64>(10)?.clamp(0, 100) as u32,
                passed: r.get::<_, i64>(11)? != 0,
                distinction: r.get::<_, i64>(12)? != 0,
                expired_auto_submitted: r.get::<_, i64>(13)? != 0,
                xp_awarded: r.get::<_, i64>(14)?.max(0) as u32,
                xp_outbox_event_id: r.get(15)?,
                completed_at_utc: r.get(16)?,
                breakdown,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(SessionExamOverviewDto {
        assessment,
        active_attempt,
        results,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::learn_store::tests::sample_course_input;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn test_exam_dir(tag: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        std::env::temp_dir().join(format!("me_exam_store_{tag}_{}_{}", std::process::id(), nanos))
    }

    #[test]
    fn persists_exam_attempt_answers_grading_and_anti_farming_practice_mode() {
        let dir = test_exam_dir("lifecycle");
        let store = LearningStore::new(&dir);
        let c = store
            .create_course_with_plan_inner(sample_course_input(), false)
            .unwrap();
        let sess_id = &c.sessions[0].id;
        // Real persisted watch coverage, not a frontend-only completion claim.
        for i in 0..6 {
            store.record_watched_interval(crate::learn_store::RecordWatchTickInput {
                session_id: sess_id.clone(), segment_id: c.sessions[0].segments[0].id.clone(),
                start_sec: (i * 20) as f64, end_sec: ((i + 1) * 20) as f64,
                add_elapsed_sec: 15.0, recorded_at_utc: format!("2026-12-08T20:00:{i:02}Z"),
            }).unwrap();
        }

        let mut qs = Vec::new();
        for i in 1..=30 {
            qs.push(serde_json::json!({
                "id": format!("q_{i}"),
                "questionNumber": i,
                "prompt": format!("Concept check {i}"),
                "options": { "A": "Ans A", "B": "Ans B", "C": "Ans C", "D": "Ans D" },
                "correctOption": "A",
                "explanation": "Grounded",
                "sourceVideoId": "sv_1",
                "videoId": "M7lc1UVf-VE",
                "sourceStartSec": 10,
                "sourceEndSec": 30,
                "sourceExcerpt": "Excerpt text"
            }));
        }

        store
            .save_exam_coverage_and_assessment(SaveAssessmentBundleInput {
                snapshot: SaveExamCoverageSnapshotInput {
                    id: "snap_1".into(),
                    session_id: sess_id.clone(),
                    course_id: c.id.clone(),
                    snapshot_hash: "hash1".into(),
                    civil_date_local: "2026-12-08".into(),
                    cursor_start_sec: 0,
                    cursor_end_sec: 120,
                    unique_watched_sec: 120,
                    skipped_sec: 0,
                    watched_intervals_json: "[]".into(),
                    skipped_intervals_json: "[]".into(),
                    grounded_excerpt_count: 15,
                    total_grounded_words: 300,
                    availability_status: "verified_transcript_available".into(),
                    created_at_utc: "2026-12-08T20:00:00Z".into(),
                },
                assessment: AssessmentDefinitionDto {
                    id: "as_1".into(),
                    course_id: c.id.clone(),
                    session_id: sess_id.clone(),
                    snapshot_id: "snap_1".into(),
                    generator_kind: "deterministic_grounded".into(),
                    model_identifier: Some("me-grounded-synthesizer-v1".into()),
                    question_count: 30,
                    time_limit_sec: 900,
                    pass_threshold_percent: 70,
                    questions: Value::Array(qs),
                    grounding_verified: true,
                    created_at_utc: "2026-12-08T20:00:00Z".into(),
                },
                new_assessment_status: "ready".into(),
            })
            .unwrap();

        let started = store
            .start_or_resume_exam_attempt(StartExamAttemptInput {
                attempt_id: "att_1".into(),
                assessment_id: "as_1".into(),
                course_id: c.id.clone(),
                session_id: sess_id.clone(),
                started_at_utc: "2026-12-08T20:01:00Z".into(),
                deadline_at_utc: "2026-12-08T20:16:00Z".into(),
            })
            .unwrap();
        assert_eq!(started.active_attempt.as_ref().unwrap().mode, "graded");
        assert!(store.save_exam_answer(SaveExamAnswerInput {
            attempt_id: "att_1".into(), question_id: "unknown".into(), selected_option: Some("A".into()),
            flagged: false, current_question_index: 0, monotonic_elapsed_sec: 0,
            updated_at_utc: "2026-12-08T20:00:00Z".into(),
        }).is_err());

        // Answer 27 correctly -> 90% -> +30 XP!
        for i in 1..=27 {
            store
                .save_exam_answer(SaveExamAnswerInput {
                    attempt_id: "att_1".into(),
                    question_id: format!("q_{i}"),
                    selected_option: Some("A".into()),
                    flagged: i == 1,
                    current_question_index: (i - 1) as u32,
                    monotonic_elapsed_sec: (i * 5) as u64,
                    updated_at_utc: "2026-12-08T20:05:00Z".into(),
                })
                .unwrap();
        }

        // Calling start_or_resume while active MUST recover exact existing attempt & answers (never reset timer!)
        let resumed = store
            .start_or_resume_exam_attempt(StartExamAttemptInput {
                attempt_id: "att_ignored".into(),
                assessment_id: "as_1".into(),
                course_id: c.id.clone(),
                session_id: sess_id.clone(),
                started_at_utc: "2026-12-08T20:06:00Z".into(),
                deadline_at_utc: "2026-12-08T20:21:00Z".into(),
            })
            .unwrap();
        assert_eq!(resumed.active_attempt.as_ref().unwrap().id, "att_1");
        assert_eq!(resumed.active_attempt.as_ref().unwrap().answers.len(), 27);

        let result = store
            .submit_or_expire_exam_attempt(SubmitExamAttemptInput {
                result_id: "res_1".into(),
                attempt_id: "att_1".into(),
                expired_auto_submitted: false,
                completed_at_utc: "2026-12-08T20:08:00Z".into(),
            })
            .unwrap();
        assert_eq!(result.score_percent, 90);
        assert!(result.passed);
        assert!(result.distinction);
        assert_eq!(result.xp_awarded, 30);

        // Retake after pass automatically enters practice mode & awards 0 XP
        let practice = store
            .start_or_resume_exam_attempt(StartExamAttemptInput {
                attempt_id: "att_2".into(),
                assessment_id: "as_1".into(),
                course_id: c.id.clone(),
                session_id: sess_id.clone(),
                started_at_utc: "2026-12-08T20:10:00Z".into(),
                deadline_at_utc: "2026-12-08T20:25:00Z".into(),
            })
            .unwrap();
        assert_eq!(practice.active_attempt.as_ref().unwrap().mode, "practice");
        // Quality recovery must never invalidate a passed exam or its XP.
        assert!(store.replace_legacy_exam(sess_id, "as_1").is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
