import type { CoachRequest, CoachResponse, ModuleId } from './contracts.ts';

type Intent = CoachRequest['helpIntent'];
type Source = { id: string; type: string; summary: string; consequences: string[]; lesson: string };
type Card = { id: string; evidence: string; practice: string };
const card = (id: string, evidence: string, practice: string): Card => ({ id, evidence, practice });

// Evidence is verbatim approved publisher material. Practice notes describe the
// fictional activity. No learner input, credential or exercise solution goes here.
const lessons: Record<ModuleId, Record<Intent, Card>> = {
  register: {
    explain: card('KB-005', 'A new account may ask for your email address and a password.',
      'Registering means creating a membership. At Willow Library, a made-up display name, username and practice email identify the member who reserves the book.'),
    why_important: card('KB-007', 'A familiar logo is not proof.',
      'A form can look like the library and still come from someone else. Knowing how you reached the form helps you decide whether to trust it with account details.'),
    real_world_example: card('KB-005', 'Even if you use the same email address to sign in, the new password should not be your email password.',
      'A reader joins a book club using an email address they already have. When the club asks them to create a password, they choose one used only for the club.'),
    next_step: card('KB-005', 'A new account may ask for your email address and a password.',
      'Read the hint under Practice email on the library form. Check whether your made-up address follows the pattern in the hint.'),
  },
  password: {
    explain: card('KB-010', 'If you would rather choose your own, try a long phrase made of random words.',
      'A passphrase is a password made from words. In this lesson, you build one for the library account to replace its temporary password.'),
    why_important: card('KB-005', 'If a shop loses a password you also use for email, someone could use it to open your inbox.',
      'A unique library password limits what someone could open if that password were exposed. Reusing it for email would put the inbox at risk too.'),
    real_world_example: card('KB-001', 'Between April and September 2023, someone used passwords stolen in other breaches to get into 23andMe accounts where those passwords had been reused.',
      'Think about which other accounts a stolen library password could open if the same password were used elsewhere.'),
    next_step: card('KB-005', 'Choose a long password just for that account.',
      'Look at the practice word list. Choose your own combination for the library and check that it differs from the temporary password.'),
  },
  mfa: {
    explain: card('KB-009', 'With two-step verification, your email service can ask for a second check as well as your password.',
      'Two-step verification adds another check when you sign in. At Willow Library, a code in the practice inbox provides that check on the new device.'),
    why_important: card('KB-009', 'Someone who steals your password has a harder time getting into your inbox.',
      'A stolen password alone may be enough for a normal sign-in. A second check gives the library another way to verify who is opening the pickup notice.'),
    real_world_example: card('KB-001', 'Between April and September 2023, someone used passwords stolen in other breaches to get into 23andMe accounts where those passwords had been reused.',
      'Consider what someone who knew a reused password would still need at the library’s second sign-in check.'),
    next_step: card('KB-004', 'Keep sign-in codes to yourself.',
      'When the practice sign-in asks for a code, check which code is current in the practice inbox. A replacement makes the earlier practice code expire.'),
  },
  recovery: {
    explain: card('KB-006', 'Look under Help or Support for account recovery.',
      'Account recovery lets you regain access when your usual sign-in fails. In the library exercise, you request a reset and use a new practice password to sign back in.'),
    why_important: card('KB-006', 'An unwanted forwarding rule could keep sending someone copies of new messages, including password reset links.',
      'A reset message can help someone regain access to an account. That makes the inbox receiving it worth protecting too.'),
    real_world_example: card('KB-002', 'On 12 May 2017, WannaCry disrupted NHS services in England.',
      'An outage can make a service unavailable even when a password is correct. A password reset helps with a forgotten password, but it cannot bring a service back online.'),
    next_step: card('KB-006', 'If you see messages you did not send, or you can no longer sign in, go straight to your email provider’s website.',
      'Start at the library’s own sign-in page. When you reach the practice inbox, compare the timing of the messages with the reset you requested.'),
  },
  scams: {
    explain: card('KB-007', 'Phishing is a message that pretends to come from someone you trust to get you to give away information.',
      'An unexpected membership message may be an impersonation. Look at what the sender wants you to do as well as who they claim to be.'),
    why_important: card('KB-007', 'If you enter a password or payment details on a page opened from a scam message, the person behind it could use those details to access an account.',
      'A small parcel fee may seem harmless. The bigger risk is whose payment page opens when you follow the link.'),
    real_world_example: card('KB-003', 'The UK’s National Cyber Security Centre (NCSC) received reports of people pretending to be its staff, usually by phone.',
      'In the library exercise, consider how you would check a caller’s claim to work for the help desk.'),
    next_step: card('KB-007', 'If the claim concerns an account you have, check it using a website or phone number you already know is genuine.',
      'Pick one claim in the practice message. Think of a way to check it that does not rely on contact details supplied by the sender.'),
  },
};

// Callers supply only the retrieved, reviewed sources for this lesson. Match
// the passage as well as the ID so a withdrawn or edited passage cannot be used.
export function lessonCard(moduleId: ModuleId, intent: Intent, sources: readonly Source[]): Card | undefined {
  const selected = lessons[moduleId][intent];
  const source = sources.find(item => item.id === selected.id);
  if (!source || source.type === 'scenario') return;
  const incident = intent === 'real_world_example' && sources.some(item => item.type === 'incident');
  if (incident && source.type !== 'incident') return;
  const passages = incident ? [source.summary] : [source.summary, ...source.consequences, source.lesson];
  if (passages.some(passage => passage.split(/(?<=[.!?])\s+/u).includes(selected.evidence))) return selected;
}

export function lessonFallback(selected: Card, intent: Intent, type: string): CoachResponse {
  const example = intent === 'real_world_example';
  const documented = example && type === 'incident';
  const answer = documented ? 'Documented incident: ' + selected.evidence
    : (example ? 'Fictional practice: ' : '') + selected.practice;
  return { mode: 'offline', answer, keyLessons: [documented ? selected.practice : selected.evidence], sourceIds: [selected.id] };
}

// These checks catch obvious additions. Word overlap alone cannot establish entailment.
export function supportedHint(answer: string, evidence: string): boolean {
  if (/[<>@/:\\\u0000-\u001f]|\b\w+\.\w+\b/u.test(answer)) return false;
  if (/\b(?:send|share|give|tell|enter|type|provide|reveal|read out)\b[^.!?]{0,55}\b(?:passwords?|codes?|pins?|details|addresses|address|numbers?|credentials?)\b/i.test(answer)) return false;
  const numbers: string[] = evidence.match(/\d+(?:[.,]\d+)*%?/g) ?? [];
  if ((answer.match(/\d+(?:[.,]\d+)*%?/g) ?? []).some(n => !numbers.includes(n))) return false;
  const terms = new Set(evidence.normalize('NFKC').toLowerCase().match(/[a-z]{4,}/g));
  const common = new Set(['that', 'this', 'your', 'from', 'with', 'they', 'when', 'have', 'them', 'into', 'then', 'only']);
  return (answer.normalize('NFKC').toLowerCase().match(/[a-z]{4,}/g) ?? []).some(word => !common.has(word) && terms.has(word));
}
