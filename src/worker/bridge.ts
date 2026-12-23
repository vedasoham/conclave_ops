// Talks to the Google Apps Script bridge (bridge/Code.gs). Every request is signed with BRIDGE_SECRET.
// Apps Script cannot read request headers, so the signature travels in the body: {ts, payload, sig}.
import { hex, hmac } from './auth';
import { HttpError, type Env } from './env';

export interface Question {
  title: string;
  /** true: multiple choice / checkboxes / dropdown / scale; false: text; null: unknown (plain response sheet). */
  choice: boolean | null;
}
export interface FormData {
  title: string;
  source: 'form' | 'sheet';
  questions: Question[];
  responses: { key: string; submitted: string; answers: Record<string, string> }[];
}
export interface Tab {
  name: string;
  headers: string[];
  rows: string[][];
}

export const BRIDGE_APP = 'previbrant';

export function bridgeMode(env: Env): 'mock' | 'set' | 'missing' {
  if (env.BRIDGE_URL === 'mock') return 'mock';
  return env.BRIDGE_URL && env.BRIDGE_SECRET ? 'set' : 'missing';
}

export async function callBridge<T>(env: Env, action: string, params: Record<string, unknown> = {}): Promise<T> {
  const mode = bridgeMode(env);
  if (mode === 'mock') return mockBridge(action, params) as T;
  if (mode === 'missing') throw new HttpError(503, 'The Google bridge is not set up: add the BRIDGE_URL and BRIDGE_SECRET secrets on the Worker.');
  const payload = JSON.stringify({ action, params });
  const ts = String(Date.now());
  const sig = hex(await hmac(env.BRIDGE_SECRET!, `${ts}.${payload}`));
  let res: Response;
  try {
    res = await fetch(env.BRIDGE_URL!, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ts, payload, sig }),
      redirect: 'follow',
      signal: AbortSignal.timeout(100_000),
    });
  } catch (e) {
    throw new HttpError(502, `Google did not answer (${(e as Error).message}). Try again in a minute.`);
  }
  const text = await res.text();
  let body: { ok?: boolean; result?: T; error?: string; app?: string };
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(
      502,
      /<html/i.test(text)
        ? 'Google returned a web page instead of data. In Apps Script, check the deployment is a Web app, runs as you, with access "Anyone", and that BRIDGE_URL ends in /exec.'
        : `Google sent an unexpected answer (HTTP ${res.status}).`,
    );
  }
  if (body.app !== BRIDGE_APP) {
    throw new HttpError(502, 'The Apps Script is still the old bridge. Replace its code with bridge/Code.gs and deploy a new version.');
  }
  if (!body.ok) throw new HttpError(502, body.error || 'The Google bridge reported an error.');
  return body.result as T;
}

// ---------------------------------------------------------------------------------------------------
// Local development stand-in (BRIDGE_URL = "mock"): a sample form with made-up answers.

const FIRST = ['Aarav', 'Diya', 'Kabir', 'Ananya', 'Vihaan', 'Isha', 'Rohan', 'Meera', 'Arjun', 'Kavya', 'Neel', 'Riya', 'Dev', 'Tara', 'Yash', 'Sanya'];
const LAST = ['Patel', 'Shah', 'Mehta', 'Desai', 'Joshi', 'Trivedi', 'Rao', 'Iyer', 'Nair', 'Kulkarni', 'Bhatt', 'Parmar'];
const ORGS = ['Sample University', 'Demo Institute of Science', 'Example BioLabs Pvt Ltd', 'Test College of Pharmacy', 'Placeholder Agri Startup', 'Mock Research Centre'];
const CATS = ['Student', 'Researcher', 'Faculty', 'Startup founder', 'Industry professional'];
const AREAS = ['Agri-biotech', 'Healthcare & diagnostics', 'Bioprocessing', 'Bioinformatics', 'Environmental biotech', 'Food technology'];
const SEEK = ['Mentorship', 'Funding', 'Collaborations', 'Jobs / internships', 'Networking'];
const EXP = ['0–1 years', '1–3 years', '3–5 years', '5+ years'];
const WHY = [
  'My lab works on stress-tolerant crop varieties and I want to meet industry partners.',
  'I am building a low-cost diagnostic kit and looking for incubation support.',
  'Interested in scale-up of fermentation processes and plant visits.',
  'I teach bioinformatics and want to connect students with startups.',
  'Exploring wastewater bioremediation; hoping to find collaborators.',
  'Curious about the biotech startup ecosystem in Gujarat.',
];

let mockCount = 18;

function mockForm(): FormData {
  const questions: Question[] = [
    { title: 'Full name', choice: false },
    { title: 'Email address', choice: false },
    { title: 'Mobile number', choice: false },
    { title: 'Institution / Organisation', choice: false },
    { title: 'You are a', choice: true },
    { title: 'Areas of interest', choice: true },
    { title: 'What are you looking for?', choice: true },
    { title: 'Experience in the field', choice: true },
    { title: 'How does your work align with Bioventure Connect?', choice: false },
  ];
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
  const some = (a: string[]) => a.filter(() => rnd() < 0.4).join(', ') || a[0]!;
  const base = Date.UTC(2026, 11, 23, 6, 0);
  const responses = Array.from({ length: mockCount }, (_, i) => {
    const f = pick(FIRST);
    const l = pick(LAST);
    return {
      key: `mock-${i + 1}`,
      submitted: new Date(base - (mockCount - i) * 7.5 * 3_600_000).toISOString(),
      answers: {
        'Full name': `${f} ${l}`,
        'Email address': `${f}.${l}${i}@example.com`.toLowerCase(),
        'Mobile number': `90000${String(10000 + i * 37).slice(-5)}`,
        'Institution / Organisation': pick(ORGS),
        'You are a': pick(CATS),
        'Areas of interest': some(AREAS),
        'What are you looking for?': some(SEEK),
        'Experience in the field': pick(EXP),
        'How does your work align with Bioventure Connect?': pick(WHY),
      },
    };
  });
  return { title: 'Pre-Vibrant registration (sample)', source: 'form', questions, responses };
}

function mockBridge(action: string, params: Record<string, unknown>): unknown {
  switch (action) {
    case 'ping':
      return { version: 'mock', runsAs: 'sample@example.com', timeZone: 'Asia/Kolkata' };
    case 'readResponses': {
      const f = mockForm();
      mockCount = Math.min(mockCount + 2, 40); // each pull "receives" two more responses
      return f;
    }
    case 'createProject':
      return { id: 'mock-sheet', url: 'https://docs.google.com/spreadsheets/d/mock-sheet/edit' };
    case 'writeProject':
      return { tabs: (params.tabs as Tab[]).length, url: 'https://docs.google.com/spreadsheets/d/mock-sheet/edit' };
    default:
      throw new HttpError(400, `Unknown bridge action ${action}`);
  }
}
