/** Levenshtein similarity ratio on 0..100 scale. */
export function fuzzRatio(a: string, b: string): number {
  const s1 = a.trim().toLowerCase();
  const s2 = b.trim().toLowerCase();
  if (!s1 && !s2) return 100;
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 100;

  const m = s1.length;
  const n = s2.length;
  const dp = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;

  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (s1[i - 1] === s2[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  const dist = dp[n];
  return (1 - dist / Math.max(m, n)) * 100;
}

/** RapidFuzz-equivalent token_set_ratio on 0..100 scale. */
export function fuzzTokenSetRatio(a: string, b: string): number {
  const tokensA = new Set((a.toLowerCase().match(/[a-z0-9]+/g) || []));
  const tokensB = new Set((b.toLowerCase().match(/[a-z0-9]+/g) || []));
  if (tokensA.size === 0 && tokensB.size === 0) return 100;
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  const intersection: string[] = [];
  const diffA: string[] = [];
  const diffB: string[] = [];

  for (const t of tokensA) {
    if (tokensB.has(t)) intersection.push(t);
    else diffA.push(t);
  }
  for (const t of tokensB) {
    if (!tokensA.has(t)) diffB.push(t);
  }

  intersection.sort();
  diffA.sort();
  diffB.sort();

  const sect = intersection.join(" ");
  const combA = [sect, ...diffA].filter(Boolean).join(" ");
  const combB = [sect, ...diffB].filter(Boolean).join(" ");

  return Math.max(
    fuzzRatio(sect, combA),
    fuzzRatio(sect, combB),
    fuzzRatio(combA, combB)
  );
}
