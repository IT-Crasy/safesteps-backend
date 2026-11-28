import published from './articles.json' with { type: 'json' };
import type { CoachRequest, CoachResponse, ModuleId } from './contracts.ts';

/** Published records only. Candidate metadata and approval receipts stay off the Worker. */
export interface Article {
  id: string;
  title: string;
  type: 'incident' | 'guidance' | 'scenario';
  summary: string;
  consequences: string[];
  lesson: string;
  modules: ModuleId[];
  tags: string[];
  organisation: string;
  url: string;
  status: string;
  reviewedAt: string;
}

const eligible = (request: CoachRequest) => (a: Article) =>
  a.status === 'reviewed' && !!a.reviewedAt && a.modules.includes(request.moduleId);

// The three guidance questions start from different articles in the leading
// group, so a module's whole reviewed library reaches learners.
const rotation: Record<CoachRequest['helpIntent'], number> = { explain: 0, why_important: 1, next_step: 2, real_world_example: 0 };

/**
 * Up to three reviewed, module-matched articles; the first is the one cited offline.
 * Order: preferred type (incident for examples, guidance otherwise), then an intent tag,
 * then articles whose first-listed module is this lesson, then single-module articles, then ID.
 * The frontend mirrors this in src/Coach.tsx to validate replies; change both together.
 */
export function retrieve(request: CoachRequest, articles: readonly Article[] = published as Article[]): Article[] {
  const { moduleId, helpIntent } = request;
  const preferred = helpIntent === 'real_world_example' ? 'incident' : 'guidance';
  const score = (a: Article) => (a.type === preferred ? 400 : a.type === 'scenario' ? 0 : 200)
    + (a.tags.includes(helpIntent) ? 4 : 0) + (a.modules[0] === moduleId ? 2 : 0) + (a.modules.length === 1 ? 1 : 0);
  const ranked = articles.filter(eligible(request))
    .sort((a, b) => score(b) - score(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const group = ranked.filter(a => a.type === ranked[0]?.type).length;
  if (!group) return [];
  const lead = ranked[rotation[helpIntent] % group];
  return [lead, ...ranked.filter(a => a !== lead)].slice(0, 3);
}

/** Cites the first eligible article in `docs`, normally the output of retrieve(). */
export function offline(request: CoachRequest, docs: readonly Article[]): CoachResponse {
  const [source] = docs.filter(eligible(request));
  if (!source) return { mode: 'offline', answer: 'No reviewed guidance is available for this lesson yet. You can still practise the activity.', keyLessons: [], sourceIds: [] };

  const consequence = source.consequences[0];
  let answer: string;
  switch (request.helpIntent) {
    case 'explain': answer = source.summary; break;
    case 'next_step': answer = `One step to consider: ${source.lesson}`; break;
    case 'why_important': answer = `${source.summary} ${consequence}`; break;
    case 'real_world_example':
      answer = source.type === 'incident'
        ? `Documented incident: ${source.title}. ${source.summary} ${consequence}`
        : `No reviewed incident is available for this lesson. ${source.summary}`;
      break;
  }
  if (source.type === 'scenario') answer = `Fictional practice: ${answer}`;
  return { mode: 'offline', answer, keyLessons: [source.lesson], sourceIds: [source.id] };
}
