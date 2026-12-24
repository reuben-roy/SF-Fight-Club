import { expect, it } from "vitest";
import type { LiveTransport, TransportCallRequest } from "@sf-fight-club/orchestrator";
import { interview } from "../server/ringside.js";
import { questionSchema } from "../src/show/contracts.js";

const input = { fighter: "kanly", question: "Where is the proof?", aired: "We teach kanji.", previous: [] };
const transport = (run: (r: TransportCallRequest) => Promise<string[]>): LiveTransport => ({
  async call(r) {
    const ids = await run(r);
    return {
      kind: "output",
      latencyMs: 12,
      tokensIn: 5,
      tokensOut: 6,
      costUsd: 0,
      output: { answer: "The app is free.", status: "Supported", ids },
    };
  },
});
const invoke = async (r: TransportCallRequest, name: string) =>
  r.executeTool!({
    id: "1",
    name,
    arguments: { url: "https://other.invalid" },
    rawArguments: "{}",
  });
it("exposes only this fighter’s public file and server-selected research destinations", async () => {
  const urls: string[] = [];
  const response = await interview(
    input,
    transport(async (r) => {
      expect(r.prompt.user).toEqual(JSON.stringify(input));
      expect(r.role).toBe("fighter");
      const file = await invoke(r, "check_file");
      expect(Object.keys(file as object)).toEqual(["E_kanly_1", "E_kanly_2", "E_kanly_3"]);
      await invoke(r, "read_product");
      await invoke(r, "read_product");
      await invoke(r, "search_launch");
      await expect(invoke(r, "fetch_page_snippet")).rejects.toThrow();
      return ["product", "E_kanly_2"];
    }),
    async (url, options) => {
      expect(options).toMatchObject({ redirect: "error" });
      urls.push(url);
      return {
        ok: true,
        status: 200,
        text: async () => (url.includes("algolia") ? '{"hits":[]}' : "<html>Free lessons</html>"),
      };
    },
  );
  expect(urls).toHaveLength(2);
  expect(urls[0]).toBe("https://p.migdal.pl/kanly/");
  expect(urls[1]).toContain("https://hn.algolia.com/");
  expect(response.sources.map((s) => s.origin)).toEqual(["Web", "File"]);
});
it("rejects invented citations, unknown fighters and result-bearing request fields", async () => {
  expect(questionSchema.safeParse({ ...input, winner: "B" }).success).toBe(false);
  expect(questionSchema.safeParse({ ...input, question: " " }).success).toBe(false);
  const client = transport(async (r) => {
    await invoke(r, "check_file");
    return ["E_fake"];
  });
  await expect(interview(input, client)).rejects.toThrow("Unverified");
  await expect(interview({ ...input, fighter: "secret" }, client)).rejects.toThrow("Unknown fighter");
  await expect(
    interview(
      input,
      transport(async () => []),
    ),
  ).rejects.toThrow("Unverified");
});
