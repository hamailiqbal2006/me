use crate::coursera_store::{
    finish_coursera_session, get_coursera_course, pause_coursera_session,
    recover_interrupted_coursera_sessions_for_owner, save_coursera_timer_checkpoint,
    start_coursera_session_with_owner, switch_coursera_active_lesson_with_elapsed,
    CourseraCourseAggregateDto, CourseraRecoveryOutcomeDto, StartCourseraSessionInput,
    SwitchCourseraActiveLessonInput, TimerSessionCheckpointInput, current_epoch_sec,
    unix_to_utc_iso,
};
use crate::learn_store::LearningStore;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const DEFAULT_CHECKPOINT_INTERVAL_MS: u64 = 5_000;

pub trait TimerClock: Send + Sync {
    fn unbiased_now_ms(&self) -> u64;
    fn wall_now_ms(&self) -> i64;
}

pub struct SystemTimerClock {
    #[cfg(not(windows))]
    start: Instant,
}

impl Default for SystemTimerClock {
    fn default() -> Self {
        Self {
            #[cfg(not(windows))]
            start: Instant::now(),
        }
    }
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn QueryUnbiasedInterruptTime(UnbiasedTime: *mut u64) -> i32;
}

impl TimerClock for SystemTimerClock {
    fn unbiased_now_ms(&self) -> u64 {
        #[cfg(windows)]
        {
            let mut ticks_100ns: u64 = 0;
            // QueryUnbiasedInterruptTime explicitly excludes time spent in Windows sleep/hibernation.
            let ok = unsafe { QueryUnbiasedInterruptTime(&mut ticks_100ns) };
            if ok != 0 {
                return ticks_100ns / 10_000;
            }
        }
        #[cfg(not(windows))]
        {
            return self.start.elapsed().as_millis() as u64;
        }
        #[cfg(windows)]
        {
            // Fallback only if OS call ever fails unexpectedly.
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0)
        }
    }

    fn wall_now_ms(&self) -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0)
    }
}

/// Deterministic clock for automated timer, sleep/hibernation, pause/resume & restart tests.
pub struct SimulatedTimerClock {
    unbiased_ms: AtomicU64,
    wall_ms: AtomicI64,
}

impl SimulatedTimerClock {
    pub fn new(initial_wall_ms: i64) -> Self {
        Self {
            unbiased_ms: AtomicU64::new(10_000),
            wall_ms: AtomicI64::new(initial_wall_ms),
        }
    }

    pub fn advance_awake_ms(&self, delta_ms: u64) {
        self.unbiased_ms.fetch_add(delta_ms, Ordering::SeqCst);
        self.wall_ms.fetch_add(delta_ms as i64, Ordering::SeqCst);
    }

    pub fn advance_sleep_ms(&self, delta_ms: u64) {
        // Wall clock advances during OS sleep/hibernation, but unbiased awake clock stays frozen!
        self.wall_ms.fetch_add(delta_ms as i64, Ordering::SeqCst);
    }
}

impl TimerClock for SimulatedTimerClock {
    fn unbiased_now_ms(&self) -> u64 {
        self.unbiased_ms.load(Ordering::SeqCst)
    }

    fn wall_now_ms(&self) -> i64 {
        self.wall_ms.load(Ordering::SeqCst)
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraTimerSnapshotDto {
    pub owner_instance_id: String,
    pub course_id: String,
    pub session_id: String,
    pub active_allocation_id: Option<String>,
    pub active_lesson_id: Option<String>,
    pub state: String,
    pub elapsed_seconds: i64,
    pub target_seconds: i64,
    pub suspend_adjusted_count: u64,
    pub checkpoint_interval_seconds: u64,
    pub last_checkpoint_at_utc: String,
}

#[derive(Clone)]
struct ActiveTimerRun {
    course_id: String,
    session_id: String,
    active_allocation_id: Option<String>,
    active_lesson_id: Option<String>,
    base_elapsed_seconds: i64,
    target_seconds: i64,
    started_unbiased_ms: u64,
    last_unbiased_ms: u64,
    last_wall_ms: i64,
    suspend_adjusted_count: u64,
    last_checkpoint_at_utc: String,
    stop_flag: Arc<AtomicBool>,
}

fn next_checkpoint_id(prefix: &str) -> String {
    static SEQ: AtomicU64 = AtomicU64::new(1);
    let n = SEQ.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{prefix}_{nanos:x}_{n:x}")
}

pub struct CourseraTimerService {
    store: Arc<LearningStore>,
    clock: Arc<dyn TimerClock>,
    owner_instance_id: String,
    checkpoint_interval_ms: u64,
    inner: Mutex<Option<ActiveTimerRun>>,
}

impl CourseraTimerService {
    pub fn new(store: Arc<LearningStore>) -> Arc<Self> {
        Self::with_clock(store, Arc::new(SystemTimerClock::default()), DEFAULT_CHECKPOINT_INTERVAL_MS)
    }

    pub fn with_clock(
        store: Arc<LearningStore>,
        clock: Arc<dyn TimerClock>,
        checkpoint_interval_ms: u64,
    ) -> Arc<Self> {
        let pid = std::process::id();
        let owner_instance_id = next_checkpoint_id(&format!("proc{pid}"));
        Arc::new(Self {
            store,
            clock,
            owner_instance_id,
            checkpoint_interval_ms: checkpoint_interval_ms.max(250),
            inner: Mutex::new(None),
        })
    }

    pub fn owner_instance_id(&self) -> &str {
        &self.owner_instance_id
    }

    fn compute_live_elapsed_locked(&self, run: &mut ActiveTimerRun) -> i64 {
        let now_unbiased = self.clock.unbiased_now_ms();
        let now_wall = self.clock.wall_now_ms();
        let unbiased_step = now_unbiased.saturating_sub(run.last_unbiased_ms);
        let wall_step = (now_wall - run.last_wall_ms).max(0) as u64;
        if wall_step > unbiased_step.saturating_add(3_000) {
            run.suspend_adjusted_count += 1;
        }
        run.last_unbiased_ms = now_unbiased;
        run.last_wall_ms = now_wall;

        let awake_delta_sec = (now_unbiased.saturating_sub(run.started_unbiased_ms) / 1000) as i64;
        (run.base_elapsed_seconds + awake_delta_sec).max(run.base_elapsed_seconds)
    }

    fn spawn_ticker(self_arc: &Arc<Self>, stop_flag: Arc<AtomicBool>, course_id: String, session_id: String) {
        let weak: Weak<Self> = Arc::downgrade(self_arc);
        let interval = Duration::from_millis(self_arc.checkpoint_interval_ms);
        let _ = std::thread::Builder::new()
            .name("coursera-timer-ticker".into())
            .spawn(move || {
                let mut slept = Duration::ZERO;
                let slice = Duration::from_millis(200);
                while !stop_flag.load(Ordering::SeqCst) {
                    std::thread::sleep(slice);
                    slept += slice;
                    if stop_flag.load(Ordering::SeqCst) {
                        break;
                    }
                    if slept >= interval {
                        slept = Duration::ZERO;
                        let Some(svc) = weak.upgrade() else {
                            break;
                        };
                        let _ = svc.persist_periodic_checkpoint(&course_id, &session_id);
                    }
                }
            });
    }

    fn persist_periodic_checkpoint(&self, course_id: &str, session_id: &str) -> Result<(), String> {
        let elapsed_now = {
            let mut guard = self.inner.lock().map_err(|_| "Timer lock poisoned".to_string())?;
            let Some(ref mut run) = *guard else {
                return Ok(());
            };
            if run.session_id != session_id || run.course_id != course_id {
                return Ok(());
            }
            self.compute_live_elapsed_locked(run)
        };
        let chk_id = next_checkpoint_id("rtick");
        save_coursera_timer_checkpoint(
            &self.store,
            TimerSessionCheckpointInput {
                course_id: course_id.to_string(),
                session_id: session_id.to_string(),
                cumulative_elapsed_seconds: elapsed_now,
                checkpoint_id: chk_id,
                expected_version: None,
            },
        )?;
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(ref mut run) = *guard {
                if run.session_id == session_id {
                    run.last_checkpoint_at_utc = unix_to_utc_iso(current_epoch_sec());
                }
            }
        }
        Ok(())
    }

    pub fn recover_on_startup(&self) -> Result<CourseraRecoveryOutcomeDto, String> {
        recover_interrupted_coursera_sessions_for_owner(
            &self.store,
            Some(&self.owner_instance_id),
            true,
        )
    }

    pub fn recover_if_orphaned(&self) -> Result<CourseraRecoveryOutcomeDto, String> {
        recover_interrupted_coursera_sessions_for_owner(
            &self.store,
            Some(&self.owner_instance_id),
            false,
        )
    }

    pub fn get_active_snapshot(&self) -> Result<Option<CourseraTimerSnapshotDto>, String> {
        let mut guard = self.inner.lock().map_err(|_| "Timer lock poisoned".to_string())?;
        let Some(ref mut run) = *guard else {
            return Ok(None);
        };
        let elapsed = self.compute_live_elapsed_locked(run);
        Ok(Some(CourseraTimerSnapshotDto {
            owner_instance_id: self.owner_instance_id.clone(),
            course_id: run.course_id.clone(),
            session_id: run.session_id.clone(),
            active_allocation_id: run.active_allocation_id.clone(),
            active_lesson_id: run.active_lesson_id.clone(),
            state: "running".to_string(),
            elapsed_seconds: elapsed,
            target_seconds: run.target_seconds,
            suspend_adjusted_count: run.suspend_adjusted_count,
            checkpoint_interval_seconds: (self.checkpoint_interval_ms / 1000).max(1),
            last_checkpoint_at_utc: run.last_checkpoint_at_utc.clone(),
        }))
    }

    pub fn notify_system_suspend(&self) -> Result<(), String> {
        let pair = {
            let guard = self.inner.lock().map_err(|_| "Timer lock poisoned".to_string())?;
            guard.as_ref().map(|r| (r.course_id.clone(), r.session_id.clone()))
        };
        if let Some((cid, sid)) = pair {
            self.persist_periodic_checkpoint(&cid, &sid)?;
        }
        Ok(())
    }

    pub fn notify_system_resume(&self) -> Result<Option<CourseraTimerSnapshotDto>, String> {
        self.get_active_snapshot()
    }

    pub fn start_or_resume(
        self: &Arc<Self>,
        input: StartCourseraSessionInput,
        spawn_background_thread: bool,
    ) -> Result<CourseraCourseAggregateDto, String> {
        {
            let guard = self.inner.lock().map_err(|_| "Timer lock poisoned".to_string())?;
            if let Some(ref existing) = *guard {
                if existing.session_id != input.session_id {
                    return Err("Another Coursera study session is already running in this application. Pause or finish it first.".into());
                }
            }
        }

        let updated = start_coursera_session_with_owner(
            &self.store,
            input.clone(),
            Some(&self.owner_instance_id),
        )?;
        let sess = updated
            .sessions
            .iter()
            .find(|s| s.id == input.session_id)
            .ok_or_else(|| "Started study session not found in course aggregate.".to_string())?;

        let now_unbiased = self.clock.unbiased_now_ms();
        let now_wall = self.clock.wall_now_ms();
        let stop_flag = {
            let mut guard = self.inner.lock().map_err(|_| "Timer lock poisoned".to_string())?;
            if let Some(ref existing) = *guard {
                if existing.session_id == input.session_id {
                    // Idempotent start of already running session
                    return Ok(updated);
                }
            }
            let flag = Arc::new(AtomicBool::new(false));
            *guard = Some(ActiveTimerRun {
                course_id: updated.id.clone(),
                session_id: sess.id.clone(),
                active_allocation_id: sess.active_allocation_id.clone(),
                active_lesson_id: sess.active_lesson_id.clone(),
                base_elapsed_seconds: sess.actual_elapsed_seconds,
                target_seconds: sess.planned_duration_minutes.max(1) * 60,
                started_unbiased_ms: now_unbiased,
                last_unbiased_ms: now_unbiased,
                last_wall_ms: now_wall,
                suspend_adjusted_count: 0,
                last_checkpoint_at_utc: unix_to_utc_iso(current_epoch_sec()),
                stop_flag: flag.clone(),
            });
            flag
        };

        if spawn_background_thread {
            Self::spawn_ticker(self, stop_flag, updated.id.clone(), sess.id.clone());
        }
        Ok(updated)
    }

    pub fn checkpoint(
        &self,
        course_id: &str,
        session_id: &str,
        checkpoint_id: &str,
        cumulative_override: Option<i64>,
        expected_version: Option<i64>,
    ) -> Result<CourseraCourseAggregateDto, String> {
        let authoritative_elapsed = {
            let mut guard = self.inner.lock().map_err(|_| "Timer lock poisoned".to_string())?;
            if let Some(ref mut run) = *guard {
                if run.session_id == session_id {
                    self.compute_live_elapsed_locked(run)
                } else {
                    cumulative_override.unwrap_or(0)
                }
            } else {
                cumulative_override.unwrap_or(0)
            }
        };

        let updated = save_coursera_timer_checkpoint(
            &self.store,
            TimerSessionCheckpointInput {
                course_id: course_id.to_string(),
                session_id: session_id.to_string(),
                cumulative_elapsed_seconds: authoritative_elapsed,
                checkpoint_id: checkpoint_id.to_string(),
                expected_version,
            },
        )?;

        if let Ok(mut guard) = self.inner.lock() {
            if let Some(ref mut run) = *guard {
                if run.session_id == session_id {
                    run.last_checkpoint_at_utc = unix_to_utc_iso(current_epoch_sec());
                }
            }
        }
        Ok(updated)
    }

    pub fn switch_active_lesson(
        &self,
        mut input: SwitchCourseraActiveLessonInput,
    ) -> Result<CourseraCourseAggregateDto, String> {
        let authoritative_elapsed = {
            let mut guard = self.inner.lock().map_err(|_| "Timer lock poisoned".to_string())?;
            if let Some(ref mut run) = *guard {
                if run.session_id == input.session_id {
                    Some(self.compute_live_elapsed_locked(run))
                } else {
                    input.cumulative_elapsed_seconds
                }
            } else {
                input.cumulative_elapsed_seconds
            }
        };
        input.cumulative_elapsed_seconds = authoritative_elapsed;
        let updated = switch_coursera_active_lesson_with_elapsed(&self.store, input.clone(), authoritative_elapsed)?;
        if let Some(sess) = updated.sessions.iter().find(|s| s.id == input.session_id) {
            if let Ok(mut guard) = self.inner.lock() {
                if let Some(ref mut run) = *guard {
                    if run.session_id == input.session_id {
                        run.active_allocation_id = sess.active_allocation_id.clone();
                        run.active_lesson_id = sess.active_lesson_id.clone();
                    }
                }
            }
        }
        Ok(updated)
    }

    pub fn pause(
        &self,
        course_id: &str,
        session_id: &str,
        checkpoint_id: &str,
        cumulative_override: Option<i64>,
        expected_version: Option<i64>,
    ) -> Result<CourseraCourseAggregateDto, String> {
        let live_elapsed = {
            let mut guard = self.inner.lock().map_err(|_| "Timer lock poisoned".to_string())?;
            if let Some(ref mut run) = *guard {
                if run.session_id == session_id {
                    self.compute_live_elapsed_locked(run)
                } else {
                    cumulative_override.unwrap_or(0)
                }
            } else {
                cumulative_override.unwrap_or(0)
            }
        };

        // Attempt transactional DB commit BEFORE clearing in-memory run so DB failure preserves state for retry.
        let updated = pause_coursera_session(
            &self.store,
            TimerSessionCheckpointInput {
                course_id: course_id.to_string(),
                session_id: session_id.to_string(),
                cumulative_elapsed_seconds: live_elapsed,
                checkpoint_id: checkpoint_id.to_string(),
                expected_version,
            },
        )?;

        if let Ok(mut guard) = self.inner.lock() {
            if guard.as_ref().is_some_and(|r| r.session_id == session_id) {
                if let Some(run) = guard.take() {
                    run.stop_flag.store(true, Ordering::SeqCst);
                }
            }
        }
        Ok(updated)
    }

    pub fn finish(
        &self,
        course_id: &str,
        session_id: &str,
        checkpoint_id: &str,
        cumulative_override: Option<i64>,
        expected_version: Option<i64>,
    ) -> Result<CourseraCourseAggregateDto, String> {
        let live_elapsed = {
            let mut guard = self.inner.lock().map_err(|_| "Timer lock poisoned".to_string())?;
            if let Some(ref mut run) = *guard {
                if run.session_id == session_id {
                    self.compute_live_elapsed_locked(run)
                } else {
                    cumulative_override.unwrap_or(0)
                }
            } else {
                cumulative_override.unwrap_or(0)
            }
        };

        let updated = finish_coursera_session(
            &self.store,
            TimerSessionCheckpointInput {
                course_id: course_id.to_string(),
                session_id: session_id.to_string(),
                cumulative_elapsed_seconds: live_elapsed,
                checkpoint_id: checkpoint_id.to_string(),
                expected_version,
            },
        )?;

        if let Ok(mut guard) = self.inner.lock() {
            if guard.as_ref().is_some_and(|r| r.session_id == session_id) {
                if let Some(run) = guard.take() {
                    run.stop_flag.store(true, Ordering::SeqCst);
                }
            }
        }
        Ok(updated)
    }

    /// Graceful process shutdown helper: flushes elapsed seconds as 'paused' instead of crash-interrupted.
    pub fn flush_on_clean_exit(&self) {
        let active = {
            let guard = self.inner.lock();
            match guard {
                Ok(g) => g.as_ref().map(|r| (r.course_id.clone(), r.session_id.clone())),
                Err(_) => None,
            }
        };
        if let Some((cid, sid)) = active {
            let _ = self.pause(&cid, &sid, &next_checkpoint_id("exit"), None, None);
        }
    }

    pub fn simulate_hard_crash_drop_in_memory(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(run) = guard.take() {
                run.stop_flag.store(true, Ordering::SeqCst);
            }
        }
    }

    pub fn reload_course(&self, course_id: &str) -> Result<CourseraCourseAggregateDto, String> {
        get_coursera_course(&self.store, course_id)
    }
}

impl Drop for CourseraTimerService {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(run) = guard.take() {
                run.stop_flag.store(true, Ordering::SeqCst);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::coursera_store::{
        confirm_coursera_schedule, create_coursera_course, CreateCourseraCourseInput,
        InitialCourseraLessonInput, InitialCourseraModuleInput, SaveCourseraAllocationInput,
        SaveCourseraScheduleBlockInput,
    };

    fn temp_vault_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("me_timer_test_{name}_{}", next_checkpoint_id("dir")));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn timer_excludes_system_sleep_and_enforces_ownership_during_refresh_vs_crash() {
        let dir = temp_vault_dir("sleep_ownership");
        let store = Arc::new(LearningStore::new(&dir));
        let clock = Arc::new(SimulatedTimerClock::new(1_797_400_000_000));
        let svc = CourseraTimerService::with_clock(store.clone(), clock.clone(), 5_000);

        let created = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/dlai-agentic-ai".into(),
                original_url: None,
                title: "Agentic AI".into(),
                instructor: Some("Andrew Ng".into()),
                description: None,
                estimated_total_minutes: Some(30),
                daily_minutes: Some(30),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![1, 2, 3]),
                start_date_local: Some("2026-12-16".into()),
                deadline_date_local: None,
                timezone_id: Some("Asia/Karachi".into()),
                initial_modules: Some(vec![InitialCourseraModuleInput {
                    title: "M1".into(),
                    lessons: vec![
                        InitialCourseraLessonInput {
                            title: "Lesson A".into(),
                            lesson_type: "video".into(),
                            estimated_minutes: Some(8),
                            external_url: None,
                        },
                        InitialCourseraLessonInput {
                            title: "Lesson B".into(),
                            lesson_type: "reading".into(),
                            estimated_minutes: Some(12),
                            external_url: None,
                        },
                        InitialCourseraLessonInput {
                            title: "Lesson C".into(),
                            lesson_type: "quiz".into(),
                            estimated_minutes: Some(10),
                            external_url: None,
                        },
                    ],
                }]),
            },
        )
        .unwrap();

        let la = created.modules[0].lessons[0].id.clone();
        let lb = created.modules[0].lessons[1].id.clone();
        let lc = created.modules[0].lessons[2].id.clone();
        let now_s = current_epoch_sec() + 3_600;
        let sched = confirm_coursera_schedule(
            &store,
            crate::coursera_store::ConfirmCourseraScheduleInput {
                course_id: created.id.clone(),
                daily_minutes: 30,
                weekday_minutes: None,
                preferred_time_local: "19:00".into(),
                selected_weekdays: vec![1, 2, 3],
                rest_dates: None,
                start_date_local: "2026-12-16".into(),
                deadline_date_local: None,
                timezone_id: Some("Asia/Karachi".into()),
                allow_lesson_splitting: Some(true),
                sessions: vec![SaveCourseraScheduleBlockInput {
                    session_number: 1,
                    lesson_ids: vec![la.clone(), lb.clone(), lc.clone()],
                    lesson_titles: vec!["Lesson A".into(), "Lesson B".into(), "Lesson C".into()],
                    allocations: Some(vec![
                        SaveCourseraAllocationInput { lesson_id: la.clone(), allocated_minutes: 8, part_number: None },
                        SaveCourseraAllocationInput { lesson_id: lb.clone(), allocated_minutes: 12, part_number: None },
                        SaveCourseraAllocationInput { lesson_id: lc.clone(), allocated_minutes: 10, part_number: None },
                    ]),
                    start_sec: now_s,
                    end_sec: now_s + 1800,
                    scheduled_date_local: "2026-12-16".into(),
                    duration_minutes: 30,
                }],
            },
        )
        .unwrap();
        let sid = sched.sessions[0].id.clone();

        // Start session -> Lesson A is active
        let started = svc
            .start_or_resume(
                StartCourseraSessionInput {
                    course_id: created.id.clone(),
                    session_id: sid.clone(),
                    initial_lesson_id: Some(la.clone()),
                    checkpoint_id: Some("t_start_a".into()),
                    expected_version: None,
                },
                false,
            )
            .unwrap();
        assert_eq!(started.sessions[0].status, "running");

        // Learn refresh must NOT interrupt a genuinely running session owned by this process!
        let refresh_outcome = svc.recover_if_orphaned().unwrap();
        assert_eq!(refresh_outcome.recovered_count, 0);

        // Study Lesson A for 8 minutes (480s) awake
        clock.advance_awake_ms(480_000);
        // Simulate 3 HOURS of Windows sleep / hibernation while timer was left running!
        clock.advance_sleep_ms(3 * 3600 * 1000);
        let snap = svc.get_active_snapshot().unwrap().unwrap();
        assert_eq!(snap.elapsed_seconds, 480, "Sleep duration MUST NOT accrue to study time");
        assert_eq!(snap.suspend_adjusted_count, 1);

        // Switch from Lesson A -> Lesson B: must attribute 480s strictly to Lesson A
        let sw1 = svc
            .switch_active_lesson(SwitchCourseraActiveLessonInput {
                course_id: created.id.clone(),
                session_id: sid.clone(),
                lesson_id: lb.clone(),
                cumulative_elapsed_seconds: None,
                checkpoint_id: "t_sw_b".into(),
                expected_version: None,
            })
            .unwrap();
        assert_eq!(sw1.sessions[0].allocations[0].recorded_study_seconds, 480);
        assert_eq!(sw1.sessions[0].allocations[1].recorded_study_seconds, 0);

        // Study Lesson B for 12 minutes (720s) -> Pause -> Resume -> Study Lesson C for 10 minutes (600s) -> Finish
        clock.advance_awake_ms(720_000);
        svc.pause(&created.id, &sid, "t_pause_b", None, None).unwrap();
        // While paused, advancing clock must NOT count!
        clock.advance_awake_ms(600_000);

        svc.start_or_resume(
            StartCourseraSessionInput {
                course_id: created.id.clone(),
                session_id: sid.clone(),
                initial_lesson_id: None,
                checkpoint_id: Some("t_resume_b".into()),
                expected_version: None,
            },
            false,
        )
        .unwrap();
        let sw2 = svc
            .switch_active_lesson(SwitchCourseraActiveLessonInput {
                course_id: created.id.clone(),
                session_id: sid.clone(),
                lesson_id: lc.clone(),
                cumulative_elapsed_seconds: None,
                checkpoint_id: "t_sw_c".into(),
                expected_version: None,
            })
            .unwrap();
        assert_eq!(sw2.sessions[0].allocations[1].recorded_study_seconds, 720);

        clock.advance_awake_ms(600_000);
        let finished = svc.finish(&created.id, &sid, "t_finish", None, None).unwrap();
        let s0 = &finished.sessions[0];
        assert_eq!(s0.status, "completed");
        assert!(s0.target_achieved);
        assert_eq!(s0.target_outcome, "achieved");
        assert_eq!(s0.actual_elapsed_seconds, 1800);
        assert_eq!(s0.allocations[0].recorded_study_seconds, 480);
        assert_eq!(s0.allocations[1].recorded_study_seconds, 720);
        assert_eq!(s0.allocations[2].recorded_study_seconds, 600);
        let alloc_sum: i64 = s0.allocations.iter().map(|a| a.recorded_study_seconds).sum();
        assert_eq!(alloc_sum, s0.actual_elapsed_seconds);

        // Unfinished lessons must stay not_started (never auto-completed)
        assert!(finished.modules[0].lessons.iter().all(|l| l.progress_status == "not_started"));

        drop(svc);
        drop(store);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn unexpected_crash_and_new_process_startup_recovers_last_checkpoint() {
        let dir = temp_vault_dir("crash_new_proc");
        let store1 = Arc::new(LearningStore::new(&dir));
        let clock1 = Arc::new(SimulatedTimerClock::new(1_797_400_000_000));
        let svc1 = CourseraTimerService::with_clock(store1.clone(), clock1.clone(), 5_000);

        let created = create_coursera_course(
            &store1,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/dlai-agentic-ai".into(),
                original_url: None,
                title: "Agentic AI".into(),
                instructor: None,
                description: None,
                estimated_total_minutes: Some(30),
                daily_minutes: Some(30),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![1]),
                start_date_local: Some("2026-12-16".into()),
                deadline_date_local: None,
                timezone_id: None,
                initial_modules: Some(vec![InitialCourseraModuleInput {
                    title: "M1".into(),
                    lessons: vec![InitialCourseraLessonInput {
                        title: "L1".into(),
                        lesson_type: "video".into(),
                        estimated_minutes: Some(30),
                        external_url: None,
                    }],
                }]),
            },
        )
        .unwrap();
        let lid = created.modules[0].lessons[0].id.clone();
        let now_s = current_epoch_sec() + 3_600;
        let sched = confirm_coursera_schedule(
            &store1,
            crate::coursera_store::ConfirmCourseraScheduleInput {
                course_id: created.id.clone(),
                daily_minutes: 30,
                weekday_minutes: None,
                preferred_time_local: "19:00".into(),
                selected_weekdays: vec![1],
                rest_dates: None,
                start_date_local: "2026-12-16".into(),
                deadline_date_local: None,
                timezone_id: None,
                allow_lesson_splitting: None,
                sessions: vec![SaveCourseraScheduleBlockInput {
                    session_number: 1,
                    lesson_ids: vec![lid.clone()],
                    lesson_titles: vec!["L1".into()],
                    allocations: None,
                    start_sec: now_s,
                    end_sec: now_s + 1800,
                    scheduled_date_local: "2026-12-16".into(),
                    duration_minutes: 30,
                }],
            },
        )
        .unwrap();
        let sid = sched.sessions[0].id.clone();
        svc1.start_or_resume(
            StartCourseraSessionInput {
                course_id: created.id.clone(),
                session_id: sid.clone(),
                initial_lesson_id: None,
                checkpoint_id: None,
                expected_version: None,
            },
            false,
        )
        .unwrap();

        clock1.advance_awake_ms(125_000);
        svc1.checkpoint(&created.id, &sid, "c_125", None, None).unwrap();

        // Advance awake 3s AFTER checkpoint, then hard crash without flush (simulates power loss)
        clock1.advance_awake_ms(3_000);
        svc1.simulate_hard_crash_drop_in_memory();
        drop(svc1);
        drop(store1);

        // Process 2 starts up after offline crash -> must recover 'interrupted' with 125s (NOT counting offline time!)
        let store2 = Arc::new(LearningStore::new(&dir));
        let clock2 = Arc::new(SimulatedTimerClock::new(1_797_450_000_000));
        let svc2 = CourseraTimerService::with_clock(store2.clone(), clock2, 5_000);
        let rec = svc2.recover_on_startup().unwrap();
        assert_eq!(rec.recovered_count, 1);

        let reloaded = svc2.reload_course(&created.id).unwrap();
        assert_eq!(reloaded.sessions[0].status, "interrupted");
        assert_eq!(reloaded.sessions[0].actual_elapsed_seconds, 125);

        drop(svc2);
        drop(store2);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
