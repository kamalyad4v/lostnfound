import { geminiClient } from "../geminiClient";
import { mockVerificationGenerate, mockVerificationGrade } from "../mockClient";
import {
  sanitizeUntrustedText,
  VERIFICATION_GENERATE_SCHEMA,
  VERIFICATION_GENERATE_SYSTEM_PROMPT,
  VERIFICATION_GRADE_SCHEMA,
  VERIFICATION_GRADE_SYSTEM_PROMPT,
  type VerificationGenerateOutput,
  type VerificationGradeOutput,
} from "../prompts";

export async function runVerificationGenerate(
  hiddenProfile: Record<string, unknown>,
  publicProfile: Record<string, unknown>
): Promise<VerificationGenerateOutput> {
  const userPrompt =
    `<hidden_profile>${JSON.stringify(hiddenProfile)}</hidden_profile>\n` +
    `<public_profile>${JSON.stringify(publicProfile)}</public_profile>`;
  return geminiClient.generateStructured<VerificationGenerateOutput>({
    namespace: "verification_generate",
    modelTier: "pro",
    systemPrompt: VERIFICATION_GENERATE_SYSTEM_PROMPT,
    userPrompt,
    schema: VERIFICATION_GENERATE_SCHEMA,
    fallbackFn: () => mockVerificationGenerate(hiddenProfile, publicProfile),
  });
}

export async function runVerificationGrade(
  questions: Array<{ id: string; question: string; expected_answer?: string; is_decoy?: boolean }>,
  answers: Record<string, string>
): Promise<VerificationGradeOutput> {
  const expectedPayload = questions.map((q) => ({
    id: q.id,
    question: q.question,
    expected: q.expected_answer || "",
    is_decoy: Boolean(q.is_decoy),
  }));
  const safeAnswers = sanitizeUntrustedText(JSON.stringify(answers));
  const userPrompt =
    `<expected>${JSON.stringify(expectedPayload)}</expected>\n` +
    `<answers>${safeAnswers}</answers>`;
  return geminiClient.generateStructured<VerificationGradeOutput>({
    namespace: "verification_grade",
    modelTier: "fast",
    systemPrompt: VERIFICATION_GRADE_SYSTEM_PROMPT,
    userPrompt,
    schema: VERIFICATION_GRADE_SCHEMA,
    fallbackFn: () => mockVerificationGrade(questions, answers),
  });
}
