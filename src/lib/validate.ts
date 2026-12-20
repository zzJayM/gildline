import {
  ALERT_KINDS,
  EVENT_LEVELS,
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  REVIEW_STATUSES,
  RUN_STATUSES,
  type AlertKind,
  type EventLevel,
  type IssuePriority,
  type IssueStatus,
  type ReviewStatus,
  type RunStatus,
} from "./types";

export class InputError extends Error {
  status = 400;
}

export function requireText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string") throw new InputError(`${field} is required`);
  const trimmed = value.trim();
  if (!trimmed) throw new InputError(`${field} is required`);
  if (trimmed.length > max) throw new InputError(`${field} is too long`);
  return trimmed;
}

export function optionalText(value: unknown, field: string, max: number): string {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") throw new InputError(`${field} must be text`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new InputError(`${field} is too long`);
  return trimmed;
}

export function requireEnum<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new InputError(`${field} is not valid`);
  }
  return value as T;
}

export function optionalEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return requireEnum(value, allowed, field);
}

export function requireNumber(value: unknown, field: string, min: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new InputError(`${field} is not valid`);
  }
  return parsed;
}

export function optionalIso(value: unknown, field: string): string {
  if (value === undefined || value === null || value === "") return new Date().toISOString();
  if (typeof value !== "string") throw new InputError(`${field} must be a date`);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new InputError(`${field} must be a date`);
  return parsed.toISOString();
}

export function issueStatus(value: unknown): IssueStatus {
  return requireEnum(value, ISSUE_STATUSES, "Status");
}

export function issuePriority(value: unknown): IssuePriority {
  return requireEnum(value, ISSUE_PRIORITIES, "Priority");
}

export function reviewStatus(value: unknown): ReviewStatus {
  return requireEnum(value, REVIEW_STATUSES, "Status");
}

export function runStatus(value: unknown): RunStatus {
  return requireEnum(value, RUN_STATUSES, "Status");
}

export function eventLevel(value: unknown): EventLevel {
  return requireEnum(value, EVENT_LEVELS, "Level");
}

export function alertKind(value: unknown): AlertKind {
  return requireEnum(value, ALERT_KINDS, "Kind");
}

export function projectKey(value: unknown): string {
  const key = requireText(value, "Project key", 12).toUpperCase();
  if (!/^[A-Z][A-Z0-9]{1,11}$/.test(key)) {
    throw new InputError("Project key must start with a letter and use only letters and numbers");
  }
  return key;
}
