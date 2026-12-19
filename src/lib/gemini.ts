import { GoogleGenAI } from "@google/genai";
import { env } from "../config/env.js";
import { serviceUnavailable } from "./app-error.js";

let client: GoogleGenAI | null = null;

export function getGemini(): GoogleGenAI {
  if (!env.GEMINI_API_KEY) throw serviceUnavailable("AI assistant is not configured (missing GEMINI_API_KEY)");
  client ??= new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  return client;
}

// gemini-2.5-flash was retired for new API users (Google 404s it); the error
// itself names gemini-3.5-flash-lite as replacement. Same generateContent API.
export const GEMINI_MODEL = "gemini-3.5-flash-lite";
