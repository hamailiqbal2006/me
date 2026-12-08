# ME. Video intelligence research / Stage 0

Status: experimental only. No runtime integration, no pretrained weights, no production checkpoint. The canonical ME repository and existing desktop app are unchanged on their original branch.

## Diagnosis

ASK ME uses a source-driven symbolic engine (packages/learn/src/knowledgeEngine.ts). The desktop context loads session evidence; a video or course question still receives only the selected session. SRT/VTT import exists, but generic YouTube audio/frame ingestion and ASR are absent. English-oriented extraction may also reject real Hindi/Hinglish evidence. Training cannot reconstruct unseen lecture content from its title.

## Source policy

Only authorized captions, user-provided notes, and independently supplied media that the user has the rights to process. No scraping or downloading YouTube streams, capturing audio from the embedded player, bypassing ads or caption permissions. Official captions.download requires permission to edit captions (https://developers.google.com/youtube/data/reference/rest/v3/captions/download). See https://developers.google.com/youtube/terms/developer-policies.

## Architecture

1. Provenance-aware acquisition and timeline coverage, with separate video/session/course scopes.
2. Local media decoding and speech segmentation for authorized media; timestamped ASR output, confidence and transcript review.
3. Native OCR trained separately on licensed/synthetic glyphs and consented screenshots; scene-change extraction. Audio alone cannot describe silent demonstrations.
4. Unified per-video timestamped evidence index (lexical BM25 first; train native semantic ranking later). Preserve original Hindi/English and code identifiers; evaluate script-aware normalization. Source quotes and general knowledge remain distinct.
5. Source-bound overview, topic retrieval, grounded explanation, quiz and revision. No unsupported extrapolation, no cross-video leakage, no claims of complete coverage from partial material.
6. Native trainable components graduate only after real held-out data, independent course/teacher/speaker splits, repeatable metrics, resource profiling and manual evaluation. Keep the current symbolic engine as a conservative fallback.

## Candidate data (not acquired)

- https://openslr.org/12/ — LibriSpeech ~1000 hours English, CC BY 4.0.
- https://huggingface.co/datasets/ai4bharat/IndicVoices — ~23.7k hours across 22 languages, CC BY 4.0; not all labeled and not all relevant Hindi. Inspect per-language release, overlaps and gates.
- https://github.com/AI4Bharat/indicSUPERB — Kathbath ~1684 hours across 12 languages, verify selected release terms.
- https://www.openslr.org/104 — MUCS Hindi-English code switching, CC BY-SA 4.0; review obligations.
- Original or consented educational recordings with independently verified speech and technical vocabulary; reserve complete courses for tests.
- Use Video-MME methodology (https://video-mme.github.io/home_page.html) as an evaluation reference, not automatic permission to download or train on source videos.

Targets (not achievements): initial 100-hour real-speech pilot; then 500–1000+ unique, licensed, labeled hours selected for English/Hindi/code switching; scale only on held-out evidence. Maintain manifest provenance, checksums, near-duplicate filtering, speaker/teacher/course splits and license review. A full multimodal generative model trained from scratch is outside a typical consumer-laptop compute budget.

## Experimental trainer

Install a compatible PyTorch distribution into an isolated environment. Run:
    python tools/video-intelligence/scratch_asr.py /path/to/manifest.jsonl /path/to/new-output --epochs 5 --batch-size 8 --device cpu

Each JSONL row: {"audio":"clips/001.wav","text":"a loop repeats work","speaker":"speaker-001","dataset":"licensed-corpus","license":"CC-BY-4.0","split":"train"}
WAVs must be mono PCM16 16 kHz, 25ms–30s. All splits required. Speaker IDs must be stable per dataset. Exact audio duplicates rejected; cross-dataset speakers and near duplicates require external curation. This is a baseline GRU-CTC trainer, not a scalable production Conformer or transcriber. A nonempty license field is not proof of permission. Keep datasets, weights, metrics and personal recordings outside Git. Outputs best.pt and metrics.json, selected on validation WER; test set evaluated once. Repeated architecture decisions require a fresh final test.

## Observed smoke run, 2026-12-09 PKT

CPU PyTorch 2.10.0; random seed 42; original synthetic English utterances generated with eSpeak; 6 train/2 validation/2 test, held-out synthetic voices. 302,229 parameters. Epoch loss 15.6475701, 10.8365088, 5.6016819. Validation and final test WER/CER 100%. This demonstrates executable training/checkpoint/metric mechanics only. Recognition failed; checkpoint rejected. No real dataset downloaded or evaluated; no video analyzed. Do not ship this checkpoint.

## Release gates (proposed)

Evaluate WER/CER separately for English, Hindi and Hinglish, technical term accuracy, timestamp overlap, evidence retrieval recall, exact source attribution, QA human-scored correctness, abstention, scope leakage, OCR character error and local runtime. Fail closed on missing media, unsupported formats and partial evidence. Start with real authorized lectures spanning multiple subjects and lengths, including 8-hour courses.
