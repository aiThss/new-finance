import type { z } from "zod";

export type AiKind = "parse-transaction" | "receipt" | "batch" | "insights";
export type AiBatch = { drafts: AiDraft[]; skipped: number };
export type AiDraft = {
  type: "expense" | "income";
  amountMinor: number;
  title: string;
  suggestedCategory: string | null;
  suggestedAccount: string | null;
  occurredAt: string;
  confidence: number;
  merchant?: string | null;
  note?: string | null;
};
export type AiContext = { now: string; timezone: string; accounts: string[]; categories: string[] };
export type AiFlow = { income: number; expense: number; net: number };
export type InsightsSummary = {
  month: string;
  current: AiFlow;
  previous: AiFlow;
  categories: { name: string; amount: number }[];
  budgets: { name: string; spent: number; remaining: number }[];
};
export type ParsePayload = { text: string; context: AiContext };
export type ReceiptPayload = { image: string; mimeType: "image/jpeg" | "image/png" | "image/webp"; hint?: string; context: AiContext };
export type BatchPayload = ReceiptPayload;
export type InsightsPayload = { question: string; summary: InsightsSummary };
export type AiPayload = ParsePayload | ReceiptPayload | InsightsPayload;

export const DEFAULT_GEMINI_BASE_URL: string;
export const MODELS: readonly [string, ...string[]];
export const MAX_IMAGE_BASE64: number;
export const MAX_BATCH: number;
export const AI_KINDS: readonly AiKind[];
export const draftSchema: z.ZodType<AiDraft>;
export const requestSchemas: Record<AiKind, z.ZodType>;

export function isValidModelName(model: unknown): model is string;
export function normalizeBaseUrl(baseUrl?: string): string;
export function geminiGenerateUrl(model: string, baseUrl?: string): string;
export function geminiModelsUrl(baseUrl?: string): string;
export function resolveModelChain(primaryEnv?: string, fallbackEnv?: string): readonly string[];
export function isThinkingConfigError(error: unknown): boolean;
export function buildGenerationConfig(model: string, kind?: AiKind | "ping", includeThinking?: boolean): Record<string, unknown>;
export function buildGenerateRequest(kind: AiKind, payload: unknown, model?: string, options?: { includeThinking?: boolean }): Record<string, unknown>;
export function buildPingRequest(model?: string, options?: { includeThinking?: boolean }): Record<string, unknown>;
export function readGenerateResponse(kind: "insights" | "ping", response: unknown): { text: string };
export function readGenerateResponse(kind: "parse-transaction" | "receipt", response: unknown): { draft: AiDraft };
export function readGenerateResponse(kind: "batch", response: unknown): AiBatch;
export function readGenerateResponse(kind: AiKind | "ping", response: unknown): { text: string } | { draft: AiDraft } | AiBatch;
export function parseAvailableModels(response: unknown): string[];
