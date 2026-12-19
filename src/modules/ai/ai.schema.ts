import { z } from "zod";

const chatMessage = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(2000),
});

export const aiChatInput = z.object({
  messages: z.array(chatMessage).min(1).max(20),
});

export type AiChatInput = z.infer<typeof aiChatInput>;
