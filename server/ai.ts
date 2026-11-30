import { GoogleGenAI } from "@google/genai";
import config from "./config.js";
import logger from "./logger.js";

let aiClient: GoogleGenAI | null = null;

export function getAiClient(): GoogleGenAI | null {
  if (!aiClient) {
    const key = config.geminiApiKey;
    if (key && key !== "MY_GEMINI_API_KEY") {
      aiClient = new GoogleGenAI({
        apiKey: key,
        // @google/genai 3.x defaults the Gemini Developer API to v1; pin v1beta
        // to keep the previous request path (the default model is a -preview model).
        apiVersion: "v1beta",
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });
      logger.info("Gemini AI client initialized");
    }
  }
  return aiClient;
}

export function getAiModel(): string {
  return config.geminiModel;
}
