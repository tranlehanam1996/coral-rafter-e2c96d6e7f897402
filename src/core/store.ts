import type { ItemStatus, LifeRecord, PriorityLevel } from "../types";
import { isCalendarDay } from "./date-utils";
import { isTimestamp } from "./exchange";

interface StoreEnvelope { version: 1; records: LifeRecord[]; savedAt: string }
type Listener = (records: readonly LifeRecord[]) => void;

const STATUSES: readonly ItemStatus[] = ["planned", "active", "done", "archived"];
const PRIORITIES: readonly PriorityLevel[] = ["low", "medium", "high"];
const STATUS_SET = new Set<string>(STATUSES);
const PRIORITY_SET = new Set<string>(PRIORITIES);

function stripLeadingBom(value: string): string {
  return value.startsWith("\uFEFF") ? value.slice(1) : value;
}

function uniqueTrimmedStrings(values: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const trimmed = stripLeadingBom(value).trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

function optionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = stripLeadingBom(value).trim();
  return trimmed ? trimmed : undefined;
}

function cloneRecord(item: LifeRecord): LifeRecord {
  const normalizedTags = Array.isArray(item.tags)
    ? uniqueTrimmedStrings(item.tags)
    : undefined;
  const normalizedDependencies = Array.isArray(item.dependsOn)
    ? uniqueTrimmedStrings(item.dependsOn)
    : undefined;

  const normalizedStatus = typeof item.status === "string" ? stripLeadingBom(item.status).trim().toLowerCase() : item.status;
  const status = STATUS_SET.has(normalizedStatus as string)
    ? (normalizedStatus as ItemStatus)
    : item.status;

  const normalizedPriority = typeof item.priority === "string" ? stripLeadingBom(item.priority).trim().toLowerCase() : item.priority;
  const priority = normalizedPriority && PRIORITY_SET.has(normalizedPriority as string)
    ? (normalizedPriority as PriorityLevel)
    : undefined;

  return {
    id: typeof item.id === "string" ? stripLeadingBom(item.id).trim() : item.id,
    title: typeof item.title === "string" ? stripLeadingBom(item.title).trim() : item.title,
    category: typeof item.category === "string" ? stripLeadingBom(item.category).trim() : item.category,
    dueDate: typeof item.dueDate === "string" ? stripLeadingBom(item.dueDate).trim() : item.dueDate,
    effort: item.effort,
    impact: item.impact,
    status,
    notes: typeof item.notes === "string" ? stripLeadingBom(item.notes).trim() : item.notes,
    createdAt: typeof item.createdAt === "string" ? stripLeadingBom(item.createdAt).trim() : item.createdAt,
    updatedAt: typeof item.updatedAt === "string" ? stripLeadingBom(item.updatedAt).trim() : item.updatedAt,
    tags: normalizedTags && normalizedTags.length ? normalizedTags : undefined,
    dependsOn: Array.isArray(item.dependsOn)
      ? (normalizedDependencies && normalizedDependencies.length ? normalizedDependencies : undefined)
      : (typeof item.dependsOn === "string" ? optionalTrimmedString(item.dependsOn) : undefined),
    project: optionalTrimmedString(item.project),
    priority,
    parentId: optionalTrimmedString(item.parentId),
    isBlocked: typeof item.isBlocked === "boolean" ? item.isBlocked : undefined,
    isCritical: typeof item.isCritical === "boolean" ? item.isCritical : undefined,
  };
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      result[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return result;
  }
  return value;
}

function recordsEqual(a: LifeRecord, b: LifeRecord): boolean {
  return JSON.stringify(canonicalize(cloneRecord(a))) === JSON.stringify(canonicalize(cloneRecord(b)));
}

function hasDirectedCycle(edges: Map<string, string[]>): boolean {
  const color = new Map<string, 0 | 1 | 2>();
  const visit = (node: string): boolean => {
    const state = color.get(node) ?? 0;
    if (state === 1) return true;
    if (state === 2) return false;
    color.set(node, 1);
    for (const next of edges.get(node) ?? []) {
      if (visit(next)) return true;
    }
    color.set(node, 2);
    return false;
  };
  for (const node of edges.keys()) {
    if (visit(node)) return true;
  }
  return false;
}

function hasValidReferences(records: readonly LifeRecord[]): boolean {
  const ids = new Set(records.map((record) => record.id));
  if (ids.size !== records.length) return false;

  for (const record of records) {
    const deps = Array.isArray(record.dependsOn)
      ? record.dependsOn
      : record.dependsOn
        ? [record.dependsOn]
        : [];
    for (const dep of deps) {
      if (!ids.has(dep)) return false;
    }
    if (record.parentId && !ids.has(record.parentId)) return false;
  }

  const combinedEdges = new Map<string, string[]>();
  for (const record of records) {
    const deps = Array.isArray(record.dependsOn)
      ? record.dependsOn
      : record.dependsOn
        ? [record.dependsOn]
        : [];
    combinedEdges.set(record.id, [...deps, ...(record.parentId ? [record.parentId] : [])]);
  }
  if (hasDirectedCycle(combinedEdges)) return false;
  return true;
}

function isStoredRecord(value: unknown): value is LifeRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const raw = value as Record<string, unknown>;

  if (typeof raw.id !== "string" || stripLeadingBom(raw.id).trim().length < 1 || stripLeadingBom(raw.id).trim().length > 120) return false;
  if (typeof raw.title !== "string" || stripLeadingBom(raw.title).trim().length < 1 || stripLeadingBom(raw.title).trim().length > 100) return false;
  if (typeof raw.category !== "string" || stripLeadingBom(raw.category).trim().length < 1) return false;
  const dueDate = typeof raw.dueDate === "string" ? stripLeadingBom(raw.dueDate).trim() : raw.dueDate;
  if (!isCalendarDay(dueDate)) return false;
  if (typeof raw.effort !== "number" || !Number.isFinite(raw.effort) || raw.effort < 1 || raw.effort > 480) return false;
  if (typeof raw.impact !== "number" || !Number.isInteger(raw.impact) || raw.impact < 1 || raw.impact > 5) return false;
  if (typeof raw.status !== "string") return false;
  const normalizedStatus = stripLeadingBom(raw.status).trim().toLowerCase();
  if (!STATUS_SET.has(normalizedStatus)) return false;
  if (typeof raw.notes !== "string" || stripLeadingBom(raw.notes).trim().length > 600) return false;
  const createdAt = typeof raw.createdAt === "string" ? stripLeadingBom(raw.createdAt).trim() : raw.createdAt;
  const updatedAt = typeof raw.updatedAt === "string" ? stripLeadingBom(raw.updatedAt).trim() : raw.updatedAt;
  if (typeof createdAt !== "string" || !isTimestamp(createdAt)) return false;
  if (typeof updatedAt !== "string" || !isTimestamp(updatedAt)) return false;

  if (raw.dependsOn !== undefined && raw.dependsOn !== null) {
    if (typeof raw.dependsOn === "string") {
      // Empty or whitespace-only values are dropped during normalization.
    } else if (Array.isArray(raw.dependsOn)) {
      if (!raw.dependsOn.every((entry) => typeof entry === "string")) return false;
    } else {
      return false;
    }
  }

  if (raw.project !== undefined && raw.project !== null) {
    if (typeof raw.project !== "string") return false;
  }
  if (raw.tags !== undefined && raw.tags !== null) {
    if (!Array.isArray(raw.tags) || !raw.tags.every((entry) => typeof entry === "string")) return false;
  }
  if (raw.priority !== undefined && raw.priority !== null) {
    if (typeof raw.priority !== "string") return false;
    const normalizedPriority = stripLeadingBom(raw.priority).trim().toLowerCase();
    if (normalizedPriority && !PRIORITY_SET.has(normalizedPriority)) return false;
  }
  if (raw.parentId !== undefined && raw.parentId !== null) {
    if (typeof raw.parentId !== "string") return false;
  }
  if (raw.isBlocked !== undefined && raw.isBlocked !== null && typeof raw.isBlocked !== "boolean") return false;
  if (raw.isCritical !== undefined && raw.isCritical !== null && typeof raw.isCritical !== "boolean") return false;

  return true;
}

export class RecordStore {
  private readonly listeners = new Set<Listener>();
  private records: LifeRecord[];

  constructor(private readonly key: string, initial: LifeRecord[]) {
    this.records = this.read(initial);
  }

  all(): readonly LifeRecord[] { return this.records.map(cloneRecord); }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.all());
    return () => this.listeners.delete(listener);
  }

  upsert(record: LifeRecord): void {
    const candidate = cloneRecord(record);
    const at = this.records.findIndex((item) => item.id === candidate.id);
    if (at >= 0) {
      if (recordsEqual(this.records[at], candidate)) return;
      this.records[at] = candidate;
    } else {
      this.records.push(candidate);
    }
    this.commit();
  }

  remove(id: string): void {
    const normalized = typeof id === "string" ? stripLeadingBom(id).trim() : id;
    if (!this.records.some((item) => item.id === normalized)) return;
    this.records = this.records.filter((item) => item.id !== normalized);
    this.commit();
  }

  removeMany(ids: string[]): void {
    if (!ids.length) return;
    const idSet = new Set(ids.map((id) => (typeof id === "string" ? stripLeadingBom(id).trim() : id)));
    const next = this.records.filter((item) => !idSet.has(item.id));
    if (next.length === this.records.length) return;
    this.records = next;
    this.commit();
  }

  replace(records: LifeRecord[]): void {
    const next = records.map(cloneRecord);
    if (next.length === this.records.length && next.every((item, index) => recordsEqual(item, this.records[index]))) {
      return;
    }
    this.records = next;
    this.commit();
  }

  updateMany(ids: string[], updates: Partial<Pick<LifeRecord, "status" | "priority">>): void {
    if (!ids.length) return;
    const idSet = new Set(ids.map((id) => (typeof id === "string" ? stripLeadingBom(id).trim() : id)));
    const hasStatus = updates.status !== undefined;
    const hasPriority = updates.priority !== undefined;
    const normalizedStatus = typeof updates.status === "string" ? stripLeadingBom(updates.status).trim().toLowerCase() : updates.status;
    const normalizedPriority = typeof updates.priority === "string" ? stripLeadingBom(updates.priority).trim().toLowerCase() : updates.priority;
    const validStatus = hasStatus && STATUS_SET.has(normalizedStatus as string) ? normalizedStatus : undefined;
    const validPriority = hasPriority && PRIORITY_SET.has(normalizedPriority as string) ? normalizedPriority : undefined;

    let changed = false;
    this.records = this.records.map((item) => {
      if (!idSet.has(item.id)) return item;
      const patch: Partial<Pick<LifeRecord, "status" | "priority">> = {};
      let recordChanged = false;
      if (hasStatus && validStatus !== undefined && item.status !== validStatus) {
        patch.status = validStatus as ItemStatus;
        recordChanged = true;
      }
      if (hasPriority && validPriority !== undefined && item.priority !== validPriority) {
        patch.priority = validPriority as PriorityLevel;
        recordChanged = true;
      }
      if (!recordChanged) return item;
      changed = true;
      return { ...cloneRecord(item), ...patch, updatedAt: new Date().toISOString() };
    });
    if (!changed) return;
    this.commit();
  }

  clear(): void {
    if (!this.records.length) return;
    this.records = [];
    this.commit();
  }

  private read(fallback: LifeRecord[]): LifeRecord[] {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(this.key);
    } catch {
      raw = null;
    }
    if (raw === null) return fallback.map(cloneRecord);

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
    } catch {
      try { localStorage.removeItem(this.key); } catch { /* ignore */ }
      return fallback.map(cloneRecord);
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      try { localStorage.removeItem(this.key); } catch { /* ignore */ }
      return fallback.map(cloneRecord);
    }
    const envelope = parsed as { version?: unknown; records?: unknown };
    if (envelope.version !== 1 || !Array.isArray(envelope.records)) {
      try { localStorage.removeItem(this.key); } catch { /* ignore */ }
      return fallback.map(cloneRecord);
    }

    const stored = envelope.records;
    if (!stored.every(isStoredRecord)) {
      try { localStorage.removeItem(this.key); } catch { /* ignore */ }
      return fallback.map(cloneRecord);
    }

    let cloned: LifeRecord[];
    try {
      cloned = (stored as LifeRecord[]).map((record) => cloneRecord(record));
    } catch {
      try { localStorage.removeItem(this.key); } catch { /* ignore */ }
      return fallback.map(cloneRecord);
    }

    if (!hasValidReferences(cloned)) {
      try { localStorage.removeItem(this.key); } catch { /* ignore */ }
      return fallback.map(cloneRecord);
    }

    return cloned;
  }

  private commit(): void {
    const envelope: StoreEnvelope = { version: 1, records: this.records.map(cloneRecord), savedAt: new Date().toISOString() };
    try {
      localStorage.setItem(this.key, JSON.stringify(envelope));
    } catch {
      // Keep the in-memory state usable when persistence is unavailable.
    }
    for (const listener of this.listeners) listener(this.all());
  }
}
