import {
  guardPacket, loadPromptTemplates, OPENCODE_GO_MODELS, renderFactCheckPrompt, type LiveTransport,
} from "@sf-fight-club/orchestrator";
import { factCheckResultSchema, loadLlmJsonSchemas, nullsToUndefined } from "@sf-fight-club/schemas";
import type { Reply } from "../src/show/contracts.js";

type Source = Reply["sources"][number];
type Claim = Pick<Reply,"answer" | "status">;
type Review = Pick<Reply,"status" | "sources" | "verification">;

// The checker gets the answer and server-selected excerpts only. It never sees
// the question, the conversation, the speaker's own rating, or any panel vote.
export async function verifyAnswer(transport: LiveTransport, claim: Claim, sources: Source[]): Promise<Review> {
  const fallback = (verification: Review["verification"]): Review => ({
    verification, sources, status: claim.status === "Inference" ? "Inference" : "Unproven",
  });
  if (!sources.length) return fallback("uncited");
  const locker = sources.map(({ title, snippet, kind }, i) => ({ id: "R" + (i+1), title, snippet, origin: kind }));
  const shot = { id: "answer", type: "pitch" as const, criterion: "problem" as const, headline: "Interview response",
    claim: claim.answer, evidence: locker.map(({ id }) => id), estimate: false };
  const { packet, flagged } = guardPacket({ stepKey: "verify-answer", round: 1 as const, shots: [shot], locker });
  if (flagged || packet.locker.some((item) => !item.snippet.trim())) return fallback("incomplete");
  try {
    const result = await transport.call({
      matchId: "ringside-check", stepKey: packet.stepKey, role: "utility", model: OPENCODE_GO_MODELS.utility,
      temperature: 0, attempt: 1, timeoutMs: 16_000, packet, schemaName: "FactCheck",
      jsonSchema: loadLlmJsonSchemas()["fact-check.json"],
      prompt: renderFactCheckPrompt(loadPromptTemplates(),{ request: packet }),
    });
    if (result.kind !== "output") return fallback("unavailable");
    const { checks } = factCheckResultSchema.parse(nullsToUndefined(result.output));
    const [check] = checks;
    if (checks.length !== 1 || !check || check.shotId !== shot.id || check.missingIds.length ||
        check.perEvidence.length !== locker.length || locker.some(({id}) =>
          check.perEvidence.filter((e) => e.evidenceId === id && e.note.trim()).length !== 1)) return fallback("incomplete");
    const marked = sources.map((source,i) => {
      const { verdict, note } = check.perEvidence.find((e) => e.evidenceId === locker[i]!.id)!;
      return { ...source, check: { verdict, note } };
    });
    const has = (value: string) => marked.some((s) => s.check.verdict === value);
    const status = check.numberContradicted || has("contradicted") ? "Disputed"
      : claim.status !== "Supported" ? claim.status
      : has("supported") ? "Supported" : has("partial") ? "Partial" : "Unproven";
    return { verification: "checked", sources: marked, status };
  } catch {
    return fallback("unavailable");
  }
}
