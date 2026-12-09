import { geminiClient } from "../geminiClient";
import { mockIntake } from "../mockClient";
import {
  INTAKE_SCHEMA,
  INTAKE_SYSTEM_PROMPT,
  type IntakeOutput,
  sanitizeUntrustedText,
} from "../prompts";

export async function runIntakeAgent(
  reportText: string,
  formFields: Record<string, unknown>
): Promise<IntakeOutput> {
  const payload = sanitizeUntrustedText(
    JSON.stringify({ text: reportText, fields: formFields })
  );
  const userPrompt = `Extract structured item fields from this untrusted report payload:\n<report>${payload}</report>`;
  return geminiClient.generateStructured<IntakeOutput>({
    namespace: "intake",
    modelTier: "fast",
    systemPrompt: INTAKE_SYSTEM_PROMPT,
    userPrompt,
    schema: INTAKE_SCHEMA,
    fallbackFn: () => mockIntake(reportText, formFields),
  });
}
