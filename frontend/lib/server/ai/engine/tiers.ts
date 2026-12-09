export function assignTier(finalScore: number, tierA = 0.9, tierB = 0.6): "A" | "B" | "C" {
  if (finalScore >= tierA) return "A";
  if (finalScore >= tierB) return "B";
  return "C";
}
