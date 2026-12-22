import { createOpenRouter } from "@openrouter/ai-sdk-provider";

const openrouter = () => createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY });

export const hasAiKey = () => Boolean(process.env.OPENROUTER_API_KEY);
export const hasImageModel = () => hasAiKey() && Boolean(process.env.IMAGE_MODEL);
export const storyModel = () => openrouter().chat(process.env.STORY_MODEL || "anthropic/claude-sonnet-5.5");
export const imageModel = () => openrouter().imageModel(process.env.IMAGE_MODEL || "");
