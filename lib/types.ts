export type Role = "origin" | "enemy" | "proof" | "objection" | "invitation";
export type StyleId = "cinematic" | "anime" | "photoreal" | "noir" | "documentary";

export interface Offer {
  coachName: string;
  offerName: string;
  audience: string;
  price: string;
  benefits: string;
  keyword: string;
  style: StyleId;
}

/** One sentence (or spoken phrase) of an interview answer. Timed when it came from the mic. */
/** One spoken word with its start and end time (seconds) in a recording. */
export interface Word {
  t: string;
  s: number;
  e: number;
}

export interface Segment {
  id: string;
  role: Role;
  text: string;
  /** Which recording of this answer the segment comes from (0 = first, 1+ = follow-ups). */
  take?: number;
  start?: number;
  end?: number;
  words?: Word[];
}

export interface Answer {
  role: Role;
  mode: "voice" | "typed";
  transcript: string;
  segments: Segment[];
  hasAudio: boolean;
  /** Number of recordings saved for this answer. */
  takes?: number;
  duration?: number;
  followUps?: string[];
  /** Only used for the client story: the coach confirms permission or anonymization. */
  permission?: boolean;
}

export interface Beat {
  id: string;
  kind: "voice" | "bridge" | "cta";
  text: string;
  segmentId?: string;
  /** Set when the coach has recorded this on-screen line in their own voice. */
  lineAudio?: { from: number; dur: number };
}

export type CaptionStyle = "bold" | "karaoke" | "boxed" | "minimal";
export type MusicKind = "none" | "calm" | "hopeful" | "tense" | "upload";
export interface Look {
  caption: CaptionStyle;
  music: MusicKind;
  musicVolume: number;
}

export interface Scene {
  id: string;
  prompt: string;
}

export interface Episode {
  number: number;
  role: Role;
  title: string;
  beats: Beat[];
  postCaption: string;
  scenes: Scene[];
  /** Hooks already tried for this episode, so "try a different hook" doesn't repeat them. */
  hooksTried?: string[];
}

export interface Story {
  role: Role;
  title: string;
  summary: string;
  quote: string;
}

export interface Project {
  id: string;
  name: string;
  updatedAt: number;
  look: Look;
  offer: Offer;
  answers: Record<Role, Answer>;
  stories: Story[];
  season: Episode[] | null;
  engine: "ai" | "draft" | null;
}

/** What the AI (or the draft engine) decides. The server turns this into episodes. */
export interface PlanDraft {
  stories: Story[];
  episodes: {
    role: Role;
    title: string;
    hookSegmentId: string;
    segmentIds: string[];
    bridge?: string;
    cliffhanger: string;
    postCaption: string;
    scenePrompts: string[];
  }[];
}

export interface Features { cloud: boolean; ai: boolean; images: boolean; transcribe: boolean; aiConfigured: boolean }
export interface BankEntry {
  projectId: string;
  projectName: string;
  updatedAt: number;
  role: Role;
  title: string;
  summary: string;
  quote: string;
  words: number;
  hasVoice: boolean;
}
