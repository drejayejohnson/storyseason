import type { Answer, Beat, Episode, Offer, PlanDraft, Project, Role, Segment, Story, StyleId, Word } from "./types";

export const ROLES: Role[] = ["origin", "enemy", "proof", "objection", "invitation"];

export const ROLE_META: Record<Role, { label: string; job: string; question: string; hint: string }> = {
  origin: {
    label: "The moment",
    job: "Builds trust in you",
    question: "Take me back to the moment you knew you had to do this work. Where were you, and what happened?",
    hint: "Name the place, the year, and what you felt. Small details beat big claims.",
  },
  enemy: {
    label: "The old way",
    job: "Names the problem and makes you the guide",
    question: "What's the common advice in your field that you've watched fail people? Tell me about a time you saw it fail.",
    hint: "Pick one piece of advice. Describe one person it failed (you count).",
  },
  proof: {
    label: "The client who almost quit",
    job: "Proof",
    question: "Tell me about a client who almost quit, or almost didn't sign up. What changed for them?",
    hint: "A real client only. Change the name if you need to. Say what they could do afterwards that they couldn't before.",
  },
  objection: {
    label: "The near no",
    job: "Handles price, time or doubt without arguing",
    question: "Think of someone who nearly said no because of money, time or doubt. What happened?",
    hint: "Quote what they said to you. Then say what they told you later.",
  },
  invitation: {
    label: "The invitation",
    job: "Asks for the comment that starts the conversation",
    question: "Who is this for right now, and what happens in the first week of working with you?",
    hint: "Describe one person you'd love to hear from, and their first week.",
  },
};

export const STYLES: Record<StyleId, { label: string; prompt: string; colors: [string, string, string] }> = {
  cinematic: { label: "Cinematic", prompt: "cinematic film still, shallow depth of field, warm practical lighting, anamorphic", colors: ["#1a1206", "#7a4a12", "#f0b254"] },
  anime: { label: "Anime", prompt: "anime illustration, soft cel shading, painterly sky, expressive lighting", colors: ["#141a3c", "#5a3f9c", "#ff8fb8"] },
  photoreal: { label: "Photorealistic", prompt: "photorealistic, natural window light, 35mm lens, candid moment", colors: ["#0e1a1c", "#2f5d62", "#cfe3da"] },
  noir: { label: "Noir", prompt: "black and white film noir, hard shadows, venetian blind light, grain", colors: ["#050505", "#3a3a3a", "#e8e8e8"] },
  documentary: { label: "Documentary", prompt: "documentary photography, handheld, available light, muted colours", colors: ["#16140f", "#5c5540", "#d9cfae"] },
};

const SCENE_IDEAS: Record<Role, string[]> = {
  origin: ["a person alone in a parked car at dusk, hands on the wheel", "an empty office late at night, one desk lamp on", "a notebook open on a kitchen table at sunrise"],
  enemy: ["a wall covered in sticky notes and to-do lists", "a tired person scrolling a phone in a dark room", "a crumpled plan in a wastebasket"],
  proof: ["a person staring at a laptop, about to close it", "two people talking across a small table, coffee between them", "the same person walking outside, shoulders loose, morning light"],
  objection: ["a hand hovering over a phone, hesitating to call", "a calendar full of crossed-out days", "a person exhaling with relief at a window"],
  invitation: ["an open door with light coming through", "a fresh page and a pen on a clean desk", "a path leading up a hill at golden hour"],
};

const NEXT_TEASE: Record<Role, string> = {
  origin: "But the real problem wasn't me. It was the advice everyone gives. That's part 2.",
  enemy: "Then one client almost quit on me, and what happened next changed how I work. Part 3.",
  proof: "Here's the thing: they almost said no before we even started. Part 4.",
  objection: "So who is this actually for? I'll tell you in the last part.",
  invitation: "",
};

export function emptyAnswer(role: Role): Answer {
  return { role, mode: "typed", transcript: "", segments: [], hasAudio: false };
}

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function emptyProject(name = "Season 1"): Project {
  return {
    id: newId(),
    name,
    updatedAt: Date.now(),
    look: { caption: "bold", music: "none", musicVolume: 0.5 },
    offer: { coachName: "", offerName: "", audience: "", price: "", benefits: "", keyword: "", style: "cinematic" },
    answers: Object.fromEntries(ROLES.map((r) => [r, emptyAnswer(r)])) as Record<Role, Answer>,
    stories: [],
    season: null,
    engine: null,
  };
}

export function splitSentences(text: string): string[] {
  const parts = text.match(/[^.!?\n]+[.!?]+["'”’)]*|[^.!?\n]+$/g) ?? [];
  return parts.map((p) => p.trim()).filter((p) => p.length > 1);
}

export function typedSegments(role: Role, text: string): Segment[] {
  return splitSentences(text).map((t, i) => ({ id: `${role}-${i}`, role, text: t }));
}

export function wordCount(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

export function keywordOf(offer: Offer): string {
  return (offer.keyword.trim() || "READY").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

const EMOTION = /\b(quit|cried|crying|broke|afraid|scared|terrified|lost|almost|never|finally|fired|debt|alone|failed|ashamed|exhausted|panic|burn(ed|t)? out|couldn'?t|worst|hated)\b/i;

function score(seg: Segment): number {
  const n = wordCount(seg.text);
  let s = 0;
  if (/\d/.test(seg.text)) s += 3;
  if (EMOTION.test(seg.text)) s += 2;
  if (n >= 6 && n <= 22) s += 1;
  if (/\bI\b/.test(seg.text)) s += 1;
  return s;
}

/** No-AI engine: picks a hook by simple rules and keeps the rest in the order it was told. */
export function draftPlan(offer: Offer, answers: Record<Role, Answer>, only?: Role, avoid: string[] = []): PlanDraft {
  const kw = keywordOf(offer);
  const stories: Story[] = [];
  const episodes: PlanDraft["episodes"] = [];
  const answered = answeredRoles(answers);
  answered.forEach((role, idx) => {
    if (only && role !== only) return;
    const segs = answers[role].segments;
    const head = segs.slice(0, Math.max(1, Math.ceil(segs.length * 0.6)));
    const fresh = head.filter((s) => !avoid.includes(s.id));
    const pool = fresh.length ? fresh : segs.filter((s) => !avoid.includes(s.id)).length ? segs.filter((s) => !avoid.includes(s.id)) : head;
    const hook = pool.reduce((best, s) => (score(s) > score(best) ? s : best), pool[0]);
    const ids: string[] = [];
    let words = wordCount(hook.text);
    for (const s of segs) {
      if (s.id === hook.id) continue;
      const n = wordCount(s.text);
      if (words + n > 105) break;
      ids.push(s.id);
      words += n;
    }
    const last = idx === answered.length - 1;
    stories.push({ role, title: ROLE_META[role].label, summary: segs.slice(0, 2).map((s) => s.text).join(" "), quote: hook.text });
    episodes.push({
      role,
      title: ROLE_META[role].label,
      hookSegmentId: hook.id,
      segmentIds: ids,
      cliffhanger: last ? "" : NEXT_TEASE[role],
      postCaption: last
        ? `${hook.text}\n\nPart ${idx + 1} of ${answered.length}. Comment ${kw} and I'll send you the details${offer.offerName ? ` on ${offer.offerName}` : ""}.`
        : `${hook.text}\n\nPart ${idx + 1} of ${answered.length}. Follow so you don't miss part ${idx + 2}.`,
      scenePrompts: SCENE_IDEAS[role],
    });
  });
  return { stories, episodes };
}

/** Turns a plan into episodes, keeping only words the coach actually said. */
export function assemble(offer: Offer, answers: Record<Role, Answer>, plan: PlanDraft): { stories: Story[]; season: Episode[] } {
  const byId = new Map<string, Segment>();
  ROLES.forEach((r) => answers[r].segments.forEach((s) => byId.set(s.id, s)));
  const kw = keywordOf(offer);
  const style = STYLES[offer.style].prompt;
  const season: Episode[] = [];
  const answered = answeredRoles(answers);
  const ordered = [...plan.episodes].filter((e) => answered.includes(e.role)).sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role));
  ordered.forEach((e) => {
    const seen = new Set<string>();
    const beats: Beat[] = [];
    let n = 0;
    const id = () => `${e.role}-b${n++}-${newId().slice(0, 4)}`;
    for (const sid of [e.hookSegmentId, ...e.segmentIds]) {
      const seg = byId.get(sid);
      if (!seg || seg.role !== e.role || seen.has(sid)) continue;
      seen.add(sid);
      beats.push({ id: id(), kind: "voice", text: seg.text, segmentId: sid });
    }
    if (!beats.length) return;
    if (e.bridge?.trim()) beats.splice(1, 0, { id: id(), kind: "bridge", text: e.bridge.trim() });
    const last = e.role === answered[answered.length - 1];
    if (last) beats.push({ id: id(), kind: "cta", text: `Comment ${kw}` });
    else if (e.cliffhanger.trim()) beats.push({ id: id(), kind: "bridge", text: e.cliffhanger.trim() });
    const prompts = (e.scenePrompts.length ? e.scenePrompts : SCENE_IDEAS[e.role]).slice(0, 3);
    season.push({
      number: answered.indexOf(e.role) + 1,
      role: e.role,
      title: e.title,
      beats,
      postCaption: e.postCaption,
      scenes: prompts.map((p, j) => ({ id: `${e.role}-scene-${j}`, prompt: `${p}, ${style}, vertical 9:16, no text, no logos` })),
      hooksTried: beats[0].segmentId ? [beats[0].segmentId] : [],
    });
  });
  return { stories: plan.stories, season };
}

/** Builds sentence-sized segments from timed words, so cuts land on word boundaries. */
export function segmentsFromWords(role: Role, take: number, words: Word[]): Segment[] {
  const out: Segment[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    const text = cur.map((w) => w.t).join(" ").replace(/\s+([,.!?;:])/g, "$1").trim();
    out.push({ id: `${role}-${take}-${out.length}`, role, take, text: text.charAt(0).toUpperCase() + text.slice(1), start: cur[0].s, end: cur[cur.length - 1].e, words: cur });
    cur = [];
  };
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    const gap = next ? next.s - w.e : 0;
    if (/[.!?]["'”’)]*$/.test(w.t) || gap > 0.9 || cur.length >= 32) flush();
  });
  flush();
  return out;
}

const FEELING = /\b(felt|feel|feeling|afraid|scared|angry|ashamed|relieved|proud|embarrassed|terrified|happy|sad|cried|nervous|anxious|excited|lonely|exhausted)\b/i;

/** No-AI follow-up questions: looks for what a good story answer is missing. */
export function draftFollowUps(role: Role, text: string): string[] {
  const n = wordCount(text);
  if (!n) return [];
  const out: string[] = [];
  if (!FEELING.test(text)) out.push("What did you feel right then? Name the feeling.");
  if (!/\d/.test(text)) out.push("When was this, and is there a number that shows what was at stake?");
  if (!/["“”]|\b(said|told|asked)\b/i.test(text)) out.push("What exactly did someone say in that moment? Give me the words.");
  if (n < 80) out.push(role === "invitation" ? "Describe one specific person you'd love to hear from this week." : "What happened next? Take me through the next few minutes.");
  return n >= 140 ? out.slice(0, 1) : out.slice(0, 2);
}

/** Brings projects saved by earlier versions up to the current shape. */
export function normalizeProject(raw: Partial<Project>): Project {
  const base = emptyProject();
  const p = { ...base, ...raw, look: { ...base.look, ...(raw.look ?? {}) }, offer: { ...base.offer, ...(raw.offer ?? {}) } } as Project;
  p.answers = { ...base.answers, ...(raw.answers ?? {}) };
  ROLES.forEach((r) => {
    const a = p.answers[r];
    if (a.hasAudio && !a.takes) a.takes = 1;
    a.segments.forEach((s) => { if (s.start != null && s.take == null) s.take = 0; });
  });
  p.season = (p.season ?? null)?.map((e) => ({ ...e, beats: e.beats.map((b, i) => (b.id ? b : { ...b, id: `${e.role}-b${i}-${newId().slice(0, 4)}` })) })) ?? null;
  return p;
}

export function answeredRoles(answers: Record<Role, Answer>): Role[] {
  return ROLES.filter((r) => answers[r].segments.length > 0);
}

export const SAMPLE: { offer: Offer; answers: Record<Role, string> } = {
  offer: {
    coachName: "Sample Coach",
    offerName: "The Calm Launch",
    audience: "First-time course creators with a day job",
    price: "$2,000",
    benefits: "Launch a first course in 8 weeks without working weekends; a simple weekly plan; feedback on every lesson",
    keyword: "CALM",
    style: "cinematic",
  },
  answers: {
    origin:
      "It was 2019 and I was sitting in my car outside the office at 7pm. I had 40 unfinished lessons on my laptop and a launch date I had already moved twice. I almost deleted the whole course that night. Instead I called my sister and told her I was done. She asked me one question: who is the first lesson for? I couldn't answer. That question is why I do this work now.",
    enemy:
      "Everyone tells you to build the whole course first and then launch it. I followed that advice for 11 months. I recorded on weekends, I edited at night, and nobody saw any of it. When I finally launched, 3 people bought. The advice isn't lazy, it's just backwards. You find out what people need by teaching them, not by hiding.",
    proof:
      "One client, I'll call her Dana, emailed me in week 3 to say she was quitting. She had a full-time job and two kids and she was exhausted. I asked her to send me the one lesson she was proud of. We launched that single lesson to 12 people on her list. Four of them paid for the rest before it existed. She finished the course in 8 weeks and never worked a Sunday.",
    objection:
      "A man told me on our first call that $2,000 was more than he had ever spent on himself. He almost hung up. I told him not to decide that day. He came back a week later and said the real cost was another year of weekends. Six weeks after that he sent me a photo of his first sale.",
    invitation:
      "This is for you if you have a half-built course and a job you can't leave yet. In the first week we pick one lesson and one small group to teach it to. You don't record anything new. By Friday you'll know if people want it.",
  },
};
