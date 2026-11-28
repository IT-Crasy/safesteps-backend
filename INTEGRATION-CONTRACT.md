# Shared integration contract
Copy identical contracts.ts and articles.json into both repos from authoritative backend export. Existing names are canonical for compatibility.

```ts
export const modules = ['register','password','mfa','recovery','scams'] as const;
export type ModuleId = typeof modules[number];
export type VideoStage = 'introduction'|'correct'|'incorrect';
export type TrainingResult = {moduleId:ModuleId;correct:boolean;attempts:number;completed:boolean;feedback:string};
export const intents = ['explain','why_important','real_world_example','next_step'] as const;
export type CoachRequest = {moduleId:ModuleId;helpIntent:typeof intents[number];readingLevel:'beginner'};
export type CoachResponse = {answer:string;keyLessons:string[];sourceIds:string[];mode:'ai'|'offline'};
```
POST /api/coach, JSON only, no additional fields. Example {"moduleId":"mfa","helpIntent":"real_world_example","readingLevel":"beginner"}. Response {"answer":"…","keyLessons":["…"],"sourceIds":["KB-004"],"mode":"ai"|"offline"}. Render citations from approved local library only; never accept arbitrary model URLs. No user inputs/credentials/code/session identifiers in payload. HTTP 204 OPTIONS, 400 invalid JSON/schema, 403 origin, 404 path, 405 method, 413 >1024 bytes, 415 content type. Valid requests return 200 offline on missing secrets, limit, failure, timeout, invalid output or unavailable knowledge. Client abort ~8s; upstream ~6.5s. Exact configured origin (local for dev; GitHub Pages origin in prod); CORS not auth. API URL public VITE_COACH_URL; secret only Worker. No-store responses. Version shared files and check equality in CI.

Knowledge schema in existing JSON: id, title, type (incident/guidance/scenario), summary, consequences[], lesson, modules[], tags[], organisation, url, status, reviewedAt. Earlier design also proposed preventiveActions, multiple sources, publication/incident dates; extend compatibly if needed. Source of truth backend. Only human-reviewed documents may ship; existing reviewed flags are test fixtures until signed off. No live web retrieval. Video stage introduction/correct/incorrect; assets public/videos/mfa-{stage}.mp4/.vtt/.txt, local result selection; no generation calls at runtime.
