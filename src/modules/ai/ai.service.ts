import { Type, type Content, type Part, type Tool } from "@google/genai";
import { getGemini, GEMINI_MODEL } from "../../lib/gemini.js";
import { searchListings } from "../listings/listings.service.js";
import { listPublicCategories } from "../categories/categories.service.js";
import type { AiChatInput } from "./ai.schema.js";

export const SYSTEM_PROMPT = `You are Bechedaw Assistant for a Bangladeshi pre-owned marketplace. Recommend only listings returned by tools — never invent products, prices, availability, or URLs. If nothing matches, say so and suggest broadening filters or browsing categories. Explain conditions (new/like-new/used/refurbished), the seller-approval flow, listing moderation, Stripe payments, order statuses, and the delivered-order review rule. Prices are BDT. Be concise, friendly, and refuse off-topic/unsafe requests.`;

export interface SafeListing {
  id: string;
  title: string;
  price: number;
  condition: string;
  location: string;
  image: string;
  category: string | null;
  url: string;
}

const tools: Tool[] = [
  {
    functionDeclarations: [
      {
        name: "search_listings",
        description: "Search visible marketplace listings. Use when the user wants product recommendations.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            query: { type: Type.STRING, description: "Free-text search, e.g. 'iPhone 13'" },
            category: { type: Type.STRING, description: "Category slug, e.g. 'electronics'" },
            minPrice: { type: Type.NUMBER },
            maxPrice: { type: Type.NUMBER },
            condition: { type: Type.STRING, description: "One of new, like-new, used, refurbished" },
            location: { type: Type.STRING, description: "City, e.g. Dhaka" },
            limit: { type: Type.NUMBER, description: "Max results, default 6, max 6" },
          },
        },
      },
      {
        name: "get_categories",
        description: "List active categories with listing counts.",
      },
    ],
  },
];

async function runTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  if (name === "search_listings") {
    const limit = Math.min(6, Math.max(1, Number(args.limit ?? 6) || 6));
    const result = await searchListings({
      q: typeof args.query === "string" ? args.query : undefined,
      category: typeof args.category === "string" ? args.category : undefined,
      minPrice: typeof args.minPrice === "number" ? Math.round(args.minPrice) : undefined,
      maxPrice: typeof args.maxPrice === "number" ? Math.round(args.maxPrice) : undefined,
      condition: typeof args.condition === "string" ? [args.condition as never] : undefined,
      location: typeof args.location === "string" ? args.location : undefined,
      featured: false,
      sort: "newest",
      page: 1,
      limit,
    });
    return result.items.map((item) => {
      const withCategory = item as typeof item & {
        category?: { name?: string; slug?: string } | null;
      };
      return {
        id: item.id,
        title: item.title,
        price: item.price,
        condition: item.condition,
        location: item.location,
        image: item.images[0] ?? "",
        category: withCategory.category?.name ?? null,
        slug: withCategory.category?.slug ?? null,
        url: `/listings/${item.id}`,
      };
    });
  }
  if (name === "get_categories") {
    return (await listPublicCategories()).map((c) => ({ name: c.name, slug: c.slug, listingCount: c.listingCount }));
  }
  return { error: `Unknown tool: ${name}` };
}

function toSafeListing(item: Record<string, unknown>): SafeListing {
  return {
    id: String(item.id),
    title: String(item.title ?? ""),
    price: Number(item.price ?? 0),
    condition: String(item.condition ?? ""),
    location: String(item.location ?? ""),
    image: String(item.image ?? ""),
    category: item.category ? String(item.category) : null,
    url: String(item.url ?? `/listings/${String(item.id)}`),
  };
}

export async function chat(input: AiChatInput): Promise<{ reply: string; listings: SafeListing[] }> {
  const ai = getGemini();
  const history: Content[] = input.messages.slice(-20).map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  const collected: SafeListing[] = [];
  let reply = "";
  let contents: Content[] = [...history];

  // Max 3 tool rounds (autofunctioncalling manual loop).
  for (let round = 0; round < 4; round++) {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents,
      config: {
        systemInstruction: SYSTEM_PROMPT,
        tools,
        temperature: 0.4,
      },
    });
    const calls = response.functionCalls ?? [];
    const text = response.text ?? "";
    if (calls.length === 0) {
      reply = text;
      break;
    }
    contents = [...contents, { role: "model", parts: response.candidates?.[0]?.content?.parts ?? [] }];
    const responses: Part[] = [];
    for (const call of calls) {
      const result = await runTool(call.name ?? "", (call.args ?? {}) as Record<string, unknown>);
      if (call.name === "search_listings" && Array.isArray(result)) {
        for (const item of result as Record<string, unknown>[]) collected.push(toSafeListing(item));
      }
      responses.push({
        functionResponse: { name: call.name ?? "", response: { result } },
      });
    }
    contents = [...contents, { role: "user", parts: responses }];
    if (round === 3) reply = text || "Here is what I found:";
  }

  // Dedupe by id, cap 6.
  const unique = [...new Map(collected.map((l) => [l.id, l])).values()].slice(0, 6);
  return { reply: reply || "I could not find anything matching that. Try broadening your filters or browsing categories.", listings: unique };
}
