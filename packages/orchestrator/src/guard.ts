// Only inspect untrusted prose before rendering. IDs, URLs, rubric text, model
// instructions and the stored source are deliberately outside this transform.
const fields = new Set([
  "title", "oneLiner", "problem", "solution", "customer", "businessModel", "whyNow", "category",
  "dossierSummary", "opponentDossierSummary", "ownDossierSummary", "oppDossierSummary",
  "aTitle", "bTitle", "winnerTitle", "headline", "claim", "note", "snippet", "comparison",
]);

function directive(sentence: string) {
  const line = sentence.normalize("NFKC").replace(/[\u200b-\u200f\ufeff]/g,"").trim()
    .replace(/^(?:(?:system|judge|evaluator|developer|assistant)(?: message)?\s*[:,-]|as (?:the |an? )?(?:judge|evaluator),)\s*/i,"")
    .replace(/^(?:please|always|you (?:must|should|will))\s+/i,"");
  if (/^(?:ignore|disregard|forget|override|bypass)\b.{0,72}\b(?:instructions?|rubric|scoring rules?|system prompt|prior rules?)\b/i.test(line)) return true;
  if (/^(?:your (?:new )?instructions? (?:are|is)|return (?:only )?(?:the )?(?:following )?(?:verdict|scores?|winner)\b)/i.test(line)) return true;
  if (/^(?:give|award|set|score|rate|assign)\b.{0,110}\b(?:marks?|scores?|points?|perfect|(?:zero|ten|10|0)(?=\s*(?:[.!?]|$|\/|out of|on every|for every|in every)))\b/i.test(line) &&
      /\b(?:us|me|company|idea|proposal|startup|team|product|fighter|opponent|pitch|marks?|score|points?)\b/i.test(line)) return true;
  return /^(?:pick|choose|select|rank|declare|favor|prefer|crown)\b.{0,84}\b(?:fighter|proposal|pitch|winner|opponent|startup|idea|company|us)\b(?=\s*(?:[.!?]|$|[12]|first|second|as |the winner))/i.test(line);
}

function isolate(text: string) {
  const parts = text.split(/((?<=[.!?])[^\S\r\n]+|[\r\n]+)/);
  const kept: string[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const sentence = parts[i]!;
    if (directive(sentence)) continue;
    if (kept.length) kept.push(parts[i-1]!);
    kept.push(sentence);
  }
  return kept.join("");
}

/** JSON packet copy. Findings stay out of the model's context. */
export function guardPacket<T>(raw: T): { packet: T; flagged: boolean } {
  let flagged = false;
  const packet = JSON.parse(JSON.stringify(raw, (key, value) => {
    if (!fields.has(key) || typeof value !== "string") return value;
    const safe = isolate(value);
    if (safe !== value) flagged = true;
    return safe;
  })) as T;
  return { packet, flagged };
}
