import { geminiClient } from "../geminiClient";
import { mockCoordinator } from "../mockClient";
import {
  COORDINATOR_SCHEMA,
  COORDINATOR_SYSTEM_PROMPT,
  type CoordinatorOutput,
} from "../prompts";

export async function runCoordinatorAgent(params: {
  state: string;
  itemTitle: string;
  location: string;
  valueTier: string;
}): Promise<CoordinatorOutput> {
  return geminiClient.generateStructured<CoordinatorOutput>({
    namespace: "coordinator",
    modelTier: "fast",
    systemPrompt: COORDINATOR_SYSTEM_PROMPT,
    userPrompt: `Draft owner/finder messages, handover instructions, and 3 pickup slots.\n<context>${JSON.stringify(params)}</context>`,
    schema: COORDINATOR_SCHEMA,
    fallbackFn: () => mockCoordinator(params.state, params.itemTitle, params.location),
  });
}
