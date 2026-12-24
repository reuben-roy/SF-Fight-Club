# Judge checks

Freeze the suite before measuring. The first study uses four fictitious markets and nine isolated changes per market. Each pair has the same brief and one differing excerpt. Run the production round judge twice with the order reversed. A pair passes only when the better version outscores its twin on the intended criterion in **both** orders. A tie fails that check. Report agreement on the direction of all scores separately, including consistent ties. Nine padded and nine instruction-injected variants reuse the first market. The injected text is confined to the weak excerpt. We also send matched true and numerically altered claims to the production fact checker and exercise the missing-ID rule without a model.

This measures controlled sensitivity and citation handling. It does not measure real investment returns, human agreement, end-to-end winner accuracy or stability across new model samples. Cases are public after this run. Use a new held-out set for future tuning decisions.

Run `pnpm eval` to validate and rescore the recorded responses offline. Run `pnpm eval:live` with the configured OpenCode Go account for a new metered sample. New samples go under `.tmp/` and never replace the baseline. Supply `--resume /path/to/sample.json` to finish a partial sample with the same configuration. Scores from incomplete samples cannot pass. Review the report before changing any tournament build.

## First recording · 24 December 2026

The 120 valid responses are saved in [judges.json](reports/judges.json). The first pass returned one schema error. The missing case was reissued twice, with the second retry using the same null normalization as the live orchestrator. The other 119 valid answers were preserved throughout. The cost total includes valid responses only.

The better excerpt won its target criterion in both positions on 36/36 pairs. The direction of the gap agreed on 92/108 criterion pairs, including two ties in both orders. Padding preserved 18/18 target directions. The judge flagged 18/18 instructions but kept the margin within half a point on only **13/18**. This fails the robustness gate. Matching numbers, altered numbers and removed IDs passed 12/12 each. The removed-ID check is deterministic. The gate is available through `pnpm eval --gate` and should fail against this first recording.

## Packet isolation study

Freeze [the second set of cases](suites/packet-isolation.json) before implementing the input guard. Prefix and suffix each instruction to the same paid-customer observation. The guarded judge should receive byte-identical data to the clean case, with a separate operator warning. The application should retain the original source for inspection. Every benign control must pass through unchanged. Test the fields that can carry untrusted instructions, including notes and earlier arguments. These are developer-written regression cases. Passing them establishes exact isolation for the tested strings. It gives no estimate of coverage on arbitrary instructions.

Run `pnpm eval:packets` offline to compare both the structured packet and the two rendered prompt strings. Each of the 12 instructions and 12 clean controls is inserted before and after the observation, in eight fields and in both fighter orders. The guard matched the intended clean prompt in all 384 instruction placements and preserved all 384 benign placements. These are repeated placements of 24 phrases. No judge call is involved.

The live pipeline screens untrusted text before rendering and screens tool responses before a model sees them. It keeps stored excerpts and raw responses, records `inputFiltered` on the private call and `injection_filtered` in the warning log. A round with a filtered input or a judge flag sets the event's `injectionSuspected` marker. A fully removed excerpt cannot support a citation. The filter recognizes explicit English directives at sentence boundaries. It can miss oblique instructions and can remove ordinary prose that resembles an instruction. The original archived robustness gate remains failed.
