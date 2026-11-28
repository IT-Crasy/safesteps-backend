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

/**
 * The at-most-three approved documents in scope for one question.
 *
 * Ranking prefers an incident for "give me an example" and guidance otherwise,
 * then a document tagged with the asked intent. Fictional scenarios score zero
 * so they rank last and can never be presented as real-world evidence. Ties
 * break on ID so the order is stable, which is what lets the frontend
 * independently re-derive the same three documents and reject a citation from
 * outside them.
 */
export function retrieve(request: CoachRequest, articles: readonly Article[] = published as Article[]): Article[] {
  const preferred = request.helpIntent === 'real_world_example' ? 'incident' : 'guidance';
  const score = (a: Article) => (a.type === preferred ? 4 : a.type === 'scenario' ? 0 : 2)
    + Number(a.tags.includes(request.helpIntent));
  return articles.filter(a => a.status === 'reviewed' && a.reviewedAt && a.modules.includes(request.moduleId))
    .sort((a, b) => score(b) - score(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, 3);
}

/**
 * The deterministic answer every learner can always be given.
 *
 * `docs` is re-ranked rather than trusted: this function is called directly
 * with unfiltered lists (see tests/knowledge.test.ts), so the review and module
 * filters have to apply here too. Re-ranking an already-retrieved list of at
 * most three records is idempotent, which is why the caller in index.ts can
 * pass its own result straight through.
 *
 * Every sentence returned is copied from an approved record. Nothing is
 * generated, paraphrased or summarised.
 */
export function offline(request: CoachRequest, docs: readonly Article[]): CoachResponse {
  const [source] = retrieve(request, docs);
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
