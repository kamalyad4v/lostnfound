import { geminiClient } from "../geminiClient";
import { mockVisionCompare, mockVisionDescribe } from "../mockClient";
import {
  sanitizeUntrustedText,
  VISION_COMPARE_SCHEMA,
  VISION_COMPARE_SYSTEM_PROMPT,
  VISION_DESCRIBE_SCHEMA,
  VISION_DESCRIBE_SYSTEM_PROMPT,
  type VisionCompareOutput,
  type VisionDescribeOutput,
} from "../prompts";

export async function runVisionDescribe(
  photoPaths: string[],
  hintText = ""
): Promise<VisionDescribeOutput> {
  if (!photoPaths || photoPaths.length === 0) {
    return {
      category: "other",
      brand: null,
      color: null,
      material: null,
      marks: [],
      contents_visible: [],
      ocr_text: [],
      identifiers: [],
      visual_description: "No photos uploaded.",
      sensitive: false,
      photo_quality: "poor",
      quality_issues: ["no_photo"],
    };
  }
  const safeHint = sanitizeUntrustedText(hintText);
  return geminiClient.generateStructured<VisionDescribeOutput>({
    namespace: "vision_describe",
    modelTier: "pro",
    systemPrompt: VISION_DESCRIBE_SYSTEM_PROMPT,
    userPrompt: `Analyze the attached item photo(s). Context hint (untrusted data): <untrusted_data>${safeHint}</untrusted_data>`,
    schema: VISION_DESCRIBE_SCHEMA,
    fallbackFn: () => mockVisionDescribe(photoPaths, hintText),
    photoPaths,
  });
}

export async function runVisionCompare(
  photosA: string[],
  photosB: string[],
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>
): Promise<VisionCompareOutput> {
  const safePayload = sanitizeUntrustedText(
    JSON.stringify({ item_a: profileA, item_b: profileB })
  );
  return geminiClient.generateStructured<VisionCompareOutput>({
    namespace: "vision_compare",
    modelTier: "pro",
    systemPrompt: VISION_COMPARE_SYSTEM_PROMPT,
    userPrompt: `Compare Item A and Item B photos and structured profiles to determine if they are the same physical item.\n<untrusted_data>${safePayload}</untrusted_data>`,
    schema: VISION_COMPARE_SCHEMA,
    fallbackFn: () => mockVisionCompare(photosA, photosB, profileA, profileB),
    labeledPhotos: [
      ["Item A photos:", photosA.slice(0, 2)],
      ["Item B photos:", photosB.slice(0, 2)],
    ],
  });
}
