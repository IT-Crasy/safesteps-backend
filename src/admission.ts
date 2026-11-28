interface LocalLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface AdmissionEnv {
  LIMIT?: LocalLimit;
  BUDGET?: LocalLimit;
  LOCAL_UNLIMITED_AI?: string;
  GLOBAL_DAILY_LIMIT?: string;
  GLOBAL_QUOTA?: {
    getByName(name: string): {
      fetch(url: string, init: { method: string }): Promise<Response>;
    };
  };
}

// Only canonical positive decimal integers enable paid attempts.
export function dailyLimit(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const cap = Number(value);
  return Number.isSafeInteger(cap) && cap > 0 && String(cap) === value ? cap : undefined;
}

const ADMISSION_TIMEOUT_MS = 700;

// Reserve immediately before one provider attempt. No caller-provided keys.
export async function admit(env: AdmissionEnv): Promise<boolean> {
  const { LIMIT, BUDGET, GLOBAL_QUOTA } = env;
  const localUnlimited = env.LOCAL_UNLIMITED_AI === 'true';
  if (!LIMIT || !BUDGET || (!localUnlimited && (!GLOBAL_QUOTA || !dailyLimit(env.GLOBAL_DAILY_LIMIT)))) return false;
  const end = Date.now() + ADMISSION_TIMEOUT_MS;
  let expired = false;
  const inTime = () => !expired && Date.now() < end;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<false>(resolve => {
    timer = setTimeout(() => { expired = true; resolve(false); }, ADMISSION_TIMEOUT_MS);
  });
  // Racing bounds the caller's wait; checking after each await prevents a
  // non-cancellable binding from starting the next gate after expiry.
  const reserve = async () => {
    if ((await LIMIT.limit({ key: 'coach' })).success !== true || !inTime()) return false;
    if ((await BUDGET.limit({ key: 'coach' })).success !== true || !inTime()) return false;
    if (localUnlimited) return inTime();
    const quota = GLOBAL_QUOTA!.getByName('coach-global');
    return (await quota.fetch('https://quota.internal/reserve', { method: 'POST' })).status === 204 && inTime();
  };
  try {
    return await Promise.race([deadline, reserve()]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
