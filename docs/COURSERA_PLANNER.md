# Coursera study planner

## Scope

ME. organizes individual Coursera courses and scheduled study blocks; actual study takes place in the user's default browser on Coursera. There is no credential collection, browser automation, scraping, enrollment synchronization, automatic syllabus retrieval, verified watch tracking, assessment or XP. Coursera may require its normal login or enrollment. Course bundles and specializations are not imported; add individual `/learn/` courses.

## Workflow

1. Open **Learn → Coursera**.
2. Add a course with its name and official Coursera course or lesson link.
3. Select the course, enter a study block title, optionally paste the lesson URL, and choose local date, time and duration (30–240 minutes).
4. Today's blocks appear in chronological order on **Today**. Open a saved lesson on Coursera using the block in either view.
5. Return to Learn → Coursera to mark a started block studied or undo that marking. Unfinished blocks may be rescheduled or removed.

Links are canonical HTTPS URLs on the exact Coursera hostname, with query/fragment removed before storage. The backend rejects arbitrary links and only opens registered course/lesson URLs through the Windows default-browser handler. The local encrypted learning database uses additive migration v5; manual completion is kept separate from verified YouTube progress/outbox.

## Scheduling boundaries

A new or rescheduled Coursera study block cannot overlap another Coursera block or an existing active native learning reservation (including exam time). Existing YouTube planning can still create overlapping reservations afterwards; generic mock Today tasks are not authoritative conflicts. Unified calendar conflict prevention is a future Chronos integration, not claimed here. Blocks are grouped by their local start date, and manual completion is not a verified certificate or course progress.

## Validation gate

The implementation has passed isolated Node tests for URL validation, date/time and local-day boundaries (Asia/Karachi and America/New_York). SQLite migration v1–v5, additive schema, foreign keys, duration/completion constraints and overlap query were exercised with plaintext in-memory SQLite. This is not a test of SQLCipher or Windows native behavior.

Before merging, use Windows with the project's normal toolchain and a disposable ME. vault:

```powershell
npm ci
npm run typecheck
npm run test:learn
npm run test:desktop
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
npm run desktop:dev
```

Manual acceptance:
- Upgrade a copied v4 vault; ensure previous courses, watch progress and assessments are retained.
- Add a valid individual course; duplicate and spoofed links fail.
- Schedule a block; overlapping requests fail; adjacent blocks succeed.
- Restart and confirm persistence. Today shows only blocks that start on the current local date.
- Open a course and lesson through the default browser; verify the URL and normal Coursera sign-in.
- Mark a started block studied; future blocks cannot be completed; undo works; no XP is issued.
- Check both themes, keyboard navigation, scrolling and narrow Windows app layout.

Windows native compilation, migration against an encrypted test vault, full UI smoke testing and actual browser opening remain pending. Keep the main branch intact until those checks pass.
