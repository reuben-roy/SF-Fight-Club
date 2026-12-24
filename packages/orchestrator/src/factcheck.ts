import { mechanicalMissingIds } from "@sf-fight-club/engine";
import type { Shot, ShotFactCheck } from "@sf-fight-club/schemas";

/**
 * Mechanical missing ids win over the model. `fabricated` is true exactly when
 * an id is missing or the model marks a specific number as contradicted (FE-7, FE-8).
 */
export function mergeFactChecks(
  shots: readonly Shot[],
  modelChecks: readonly ShotFactCheck[],
  locker: ReadonlySet<string>,
  unusable: ReadonlySet<string> = new Set(),
): ShotFactCheck[] {
  return shots.map((shot) => {
    const rows = modelChecks.filter((check) => check.shotId === shot.id);
    const fromModel = rows.length === 1 ? rows[0] : undefined;
    const missingIds = [...new Set(mechanicalMissingIds(shot, locker))];
    const perEvidence = [...new Set(shot.evidence)].filter((id) => locker.has(id)).map((evidenceId) => {
      if (unusable.has(evidenceId)) return {
        evidenceId, verdict: "unsupported" as const, note: "The excerpt contained no usable evidence after screening.",
      };
      const matches = fromModel?.perEvidence.filter((item) => item.evidenceId === evidenceId) ?? [];
      return matches.length === 1 ? matches[0]! : {
        evidenceId, verdict: "unsupported" as const, note: "No unique check returned for this citation.",
      };
    });
    const numberContradicted = Boolean(fromModel?.numberContradicted &&
      perEvidence.some((item) => item.verdict === "contradicted"));
    return {
      shotId: shot.id,
      missingIds,
      perEvidence,
      numberContradicted,
      fabricated: missingIds.length > 0 || numberContradicted,
    };
  });
}
