export type AiCauseKind =
  | "key"
  | "leaked"
  | "restricted"
  | "verify"
  | "billing"
  | "precondition"
  | "region"
  | "quota"
  | "overload"
  | "google"
  | "model"
  | "slow"
  | "large"
  | "request"
  | "blocked"
  | "incomplete"
  | "noAmount"
  | "noRows"
  | "draft"
  | "unreadable"
  | "network"
  | "unknown";

export type AiAttempt = { model: string; kind: AiCauseKind; status: number; code: string; info: string; retry: boolean };
type FailureInit = { status?: number; code?: string; info?: string; retry?: boolean };

export const ATTEMPT_MS: number;
export const TOTAL_MS: number;
export const CAUSES: Record<AiCauseKind, { code: string; keyed?: boolean; title: string; fix: string }>;
export class AiFailure extends Error {
  constructor(kind: AiCauseKind, init?: FailureInit);
  kind: AiCauseKind;
  status: number;
  code: string;
  info: string;
  retry: boolean;
}
export class AiChainError extends Error {
  constructor(attempts: AiAttempt[]);
  attempts: AiAttempt[];
}
export function safeCode(value: unknown): string;
export function scrub(text: unknown): string;
export function failureFromResponse(status: number, body: string): AiFailure;
export function runChain<T>(
  models: readonly string[],
  call: (model: string, signal: AbortSignal) => Promise<T>,
  options: { signal: AbortSignal; attemptMs?: number; onFail?: (attempt: AiAttempt) => void },
): Promise<T>;
export function attemptLine(attempt: AiAttempt): string;
export function describeFailure(attempts: AiAttempt[], owner: "personal" | "server"): { message: string; detail: string };
