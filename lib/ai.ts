export const hasAiKey = () => Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN);
export const storyModel = () => process.env.STORY_MODEL || "anthropic/claude-sonnet-5.5";
export const imageModel = () => process.env.IMAGE_MODEL || "";
