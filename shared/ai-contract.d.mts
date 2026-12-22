import type { z } from "zod";

export type AiKind = "parse-transaction" | "receipt" | "insights";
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
export type InsightsPayload = { question: string; summary: InsightsSummary };
export type AiPayload = ParsePayload | ReceiptPayload | InsightsPayload;

export const MODELS: readonly [string, ...string[]];
export const MAX_IMAGE_BASE64: number;
export const AI_KINDS: readonly AiKind[];
export const draftSchema: z.ZodType<AiDraft>;
export const requestSchemas: Record<AiKind, z.ZodType>;
export function buildInteraction(kind: AiKind, payload: unknown, model?: string): Record<string, unknown>;
export function readInteraction(kind: "insights", response: unknown): { text: string };
export function readInteraction(kind: "parse-transaction" | "receipt", response: unknown): { draft: AiDraft };
export function readInteraction(kind: AiKind, response: unknown): { text: string } | { draft: AiDraft };
