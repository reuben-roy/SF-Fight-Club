import { z } from "zod";

export const questionSchema = z.strictObject({
  fighter: z.string().trim().min(1).max(80),
  question: z.string().trim().min(1).max(500),
  aired: z.string().max(1200),
  previous: z
    .array(
      z.strictObject({
        question: z.string().max(500),
        answer: z.string().max(700),
      }),
    )
    .max(3),
});
export type Question = z.infer<typeof questionSchema>;

export const replySchema = z.object({
  answer: z.string().min(1).max(700),
  status: z.enum(["Supported", "Inference", "Unproven"]),
  sources: z.array(
    z.object({
      title: z.string(),
      url: z.url({ protocol: /^https$/ }),
      snippet: z.string(),
      origin: z.enum(["File", "Web"]),
    }),
  ),
  activity: z.array(z.string()),
});
export type Reply = z.infer<typeof replySchema>;
