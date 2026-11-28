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

export function retrieve(request: CoachRequest, articles: readonly Article[] = published as Article[]): Article[] {
  const preferred = request.helpIntent === 'real_world_example' ? 'incident' : 'guidance';
  const score = (a: Article) => (a.type === preferred ? 4 : a.type === 'scenario' ? 0 : 2)
    + Number(a.tags.includes(request.helpIntent));
  return articles.filter(a => a.status === 'reviewed' && a.reviewedAt && a.modules.includes(request.moduleId))
    .sort((a, b) => score(b) - score(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, 3);
}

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
