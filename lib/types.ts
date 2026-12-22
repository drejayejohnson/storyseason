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
export interface Segment {
  id: string;
  role: Role;
  text: string;
  start?: number;
  end?: number;
}

export interface Answer {
  role: Role;
  mode: "voice" | "typed";
  transcript: string;
  segments: Segment[];
  hasAudio: boolean;
  duration?: number;
  /** Only used for the client story: the coach confirms permission or anonymization. */
  permission?: boolean;
}

export interface Beat {
  kind: "voice" | "bridge" | "cta";
  text: string;
  segmentId?: string;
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
}

export interface Story {
  role: Role;
  title: string;
  summary: string;
  quote: string;
}

export interface Project {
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
