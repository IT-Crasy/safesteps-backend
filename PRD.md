# SafeSteps AI — shared product baseline (PRD v1.2)
28 November 2026 • Digital Safety CIC • Slide 7 excluded.

## Provenance and approval
Keynote slides 13–16: accessible, realistic, safe fictional training for low digital confidence; registration, passwords, MFA, account recovery; protect privacy, simulated verification or safeguarded live data; demonstrate a complete journey and community testing plan. The team chose the stricter fictional-only approach. Slide 21 judging: working product 25%, differentiation 20%, problem 15%, first 100 users/scaling 15%, revenue 15%, pitch 10%. Slide 22 deadline 19:00.
Round 1: SafeSteps AI, all audiences, all ten original features retained on roadmap, privacy-first, P0→P1→P2. Round 2: approved PRD, predefined contextual coach, English only, defer voice, free core + organisational licensing. Round 3: approved stories, React/TS/Vite, GitHub Pages, OpenAI with fallback, four people, source-backed cybersecurity knowledge base. Round 4: approved UX/architecture, Cloudflare Worker, curated JSON/tag RAG, 12 reviewed articles, separate repositories; requested introduction and outcome-specific video. Round 5: approved backlog and assignments, three MFA videos first, mixed illustration/virtual presenter, no external video tool. Existing narrated illustrated MP4 assets are provided in previous code package. No claim of full team consensus beyond submitted approvals.

## Product
Vision: practise safely, learn confidently, go online independently. Audiences: older adults, digitally excluded people, scam-vulnerable people, community volunteers/tutors. Fictional personas: Margaret (older adult), David (beginner), Aisha (scam awareness), Sarah (volunteer). Core journey: welcome/confidence → registration → password → MFA → recovery → scam practice → progress/confidence → reset. P0: accessible onboarding, registration, password, MFA, recovery, privacy. P1: contextual AI, scams, progress, knowledge, three MFA videos. P2: synthetic volunteer dashboard; additional videos only if time. Voice and additional languages deferred. No live authentication, email/SMS, persistent personal data, real credentials, microphone, tracking or unrestricted AI chat.
Success targets (proposed, not measured): ≥80% journey completion, ≥1/5 confidence increase, ≥70% without volunteer intervention, ≥80% understanding MFA and scam answers; zero critical privacy/accessibility defects and credential transmission. Pilot 5–10 consenting learners via community partner, then first 100 via libraries/charities; no confirmed partners. Free core with organisational licensing. Working demo and community plan required.

## Cross-cutting requirements
Plain English, supportive feedback, no unnecessary time pressure, WCAG 2.2 AA target (not certified), keyboard, mobile, 200% zoom, contrast ≥4.5:1 for normal text, 18px body, 48px controls, reduced motion, initial load target 3s under agreed test conditions. Core independent of AI. No personal information stored or sent; reset/refresh clears in-memory learner state; review infrastructure IP/log retention. No actual credentials in tests. Release only after real build, browser E2E, content review, privacy and accessibility checks. Do not claim compliance or live AI until verified.

## Team
Qinghe Liu frontend/UX; Isaac training; Thomas AI/knowledge; Mark integration/QA/release. Separate frontend and backend repositories. Code release candidate is a starting point, not authority over approved requirements. Prior local checks 52 passed (32 backend, 4 frontend static, 16 Chromium using React 18.2 harness); intended React 19/Vite build, live OpenAI and production HTTPS/CORS unverified. Human content review pending despite existing JSON reviewed flags.

# Backend PRD — v1.2 export
Read shared baseline. Own EP-07 contextual coach (FR-013, US-027–030), EP-11 knowledge (FR-021–030, US-042–048), EP-12 content support (FR-036,038,040) and privacy EP-06 (US-022–026). No account server, learner database, email/SMS, stored progress or video generation endpoint. Core frontend must work without backend.

| Requirement | Acceptance |
|---|---|
| FR-021–024 | 12 source-backed articles, documented incidents and consequences, prevention and module links; human publication approval. |
| FR-025–030 | Retrieve relevant reviewed entries, cite trustworthy source IDs, offline guidance, distinguish fact/fiction, maintain source and review date, independent content updates. |
| FR-013 | Contextual coach for predefined lesson/help IDs only; simple supportive English, hints not answers, no personal data; fallback on error. |
| FR-036,038,040 | Review three MFA video scripts, captions and transcripts for educational accuracy, clearly identify AI-assisted assets; video generation not a backend runtime dependency. |
| PR-001–010 | No actual accounts, no real details, no persistent personal info, no real delivery, local password checks, predefined context only, reset client state, no mic, synthetic dashboard, privacy notices. Backend owns API data boundary, secrets, logging and cost controls. |
