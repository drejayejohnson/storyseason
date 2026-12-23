import { createOpenRouter } from "@openrouter/ai-sdk-provider";

const openrouter = () => createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY });

export const hasAiKey = () => Boolean(process.env.OPENROUTER_API_KEY);
export const storyModel = () => openrouter().chat(process.env.STORY_MODEL || "anthropic/claude-sonnet-5.6");
export const imageModelId = () => process.env.IMAGE_MODEL || "google/gemini-3.1-flash-image";
