import type { z } from "zod";

export async function readApi<T>(url: string, schema: z.ZodType<T>, payload?: unknown): Promise<T> {
  const response = await fetch(url, payload === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    if (data && typeof data === "object" && "error" in data && typeof data.error === "string") {
      throw new Error(data.error);
    }
    throw new Error(`Request failed (HTTP ${response.status}).`);
  }
  return schema.parse(await response.json());
}
