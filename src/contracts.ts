export const modules = ['register','password','mfa','recovery','scams'] as const;
export type ModuleId = typeof modules[number];
export type VideoStage = 'introduction'|'correct'|'incorrect';
export type TrainingResult = {moduleId:ModuleId;correct:boolean;attempts:number;completed:boolean;feedback:string};
export const intents = ['explain','why_important','real_world_example','next_step'] as const;
export type CoachRequest = {moduleId:ModuleId;helpIntent:typeof intents[number];readingLevel:'beginner'};
export type CoachResponse = {answer:string;keyLessons:string[];sourceIds:string[];mode:'ai'|'offline'};
