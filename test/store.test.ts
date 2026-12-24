import { describe, expect, it, beforeEach } from "vitest";
import { RecordStore } from "../src/core/store";
import type { LifeRecord } from "../types";

const rec = (overrides: Partial<LifeRecord> = {}): LifeRecord => ({
  id: "one", title: "Example", category: "Documents", dueDate: "2026-08-20", effort: 30,
  impact: 3, status: "planned", notes: "", createdAt: "2026-08-01T00:00:00Z",
  updatedAt: "2026-08-01T00:00:00Z", ...overrides,
});

describe("record store", () => {
  beforeEach(() => {
    const backing: Record<string, string> = {};
    (globalThis as any).localStorage = {
      getItem: (key: string) => (Object.prototype.hasOwnProperty.call(backing, key) ? backing[key] : null),
      setItem: (key: string, value: string) => { backing[key] = value; },
      removeItem: (key: string) => { delete backing[key]; },
    };
  });

  it("starts from fallback when storage is empty", () => {
    const store = new RecordStore("k", [rec()]);
    expect(store.all()).toHaveLength(1);
  });

  it("upserts and removes records", () => {
    const store = new RecordStore("k", []);
    store.upsert(rec());
    expect(store.all()).toHaveLength(1);
    store.remove("one");
    expect(store.all()).toHaveLength(0);
  });

  it("recovers from corrupt JSON", () => {
    localStorage.setItem("k", "{not json");
    const store = new RecordStore("k", [rec({ id: "fallback" })]);
    expect(store.all()).toHaveLength(1);
    expect(store.all()[0].id).toBe("fallback");
    expect(localStorage.getItem("k")).toBeNull();
  });

  it("recovers from records with circular dependencies", () => {
    const a = rec({ id: "a", dependsOn: "b" });
    const b = rec({ id: "b", dependsOn: "a" });
    const envelope = JSON.stringify({ version: 1, records: [a, b], savedAt: "2026-08-01T00:00:00Z" });
    localStorage.setItem("k", envelope);
    const store = new RecordStore("k", [rec({ id: "fallback" })]);
    expect(store.all()).toHaveLength(1);
    expect(store.all()[0].id).toBe("fallback");
  });

  it("notifies subscribers", () => {
    const store = new RecordStore("k", []);
    let seen = 0;
    const unsubscribe = store.subscribe((records) => { seen = records.length; });
    store.upsert(rec());
    expect(seen).toBe(1);
    unsubscribe();
  });

  it("normalizes whitespace and casing in stored records during recovery", () => {
    const stored = rec({
      id: " one ", title: " Example ", status: " ACTIVE ", priority: " High ",
      dueDate: " 2026-08-20 ", createdAt: " 2026-08-01T00:00:00Z ", updatedAt: " 2026-08-01T00:00:00Z ",
    });
    const envelope = JSON.stringify({ version: 1, records: [stored], savedAt: "2026-08-01T00:00:00Z" });
    localStorage.setItem("k", envelope);
    const store = new RecordStore("k", []);
    expect(store.all()[0]).toMatchObject({
      id: "one", title: "Example", status: "active", priority: "high",
      dueDate: "2026-08-20", createdAt: "2026-08-01T00:00:00Z", updatedAt: "2026-08-01T00:00:00Z",
    });
  });

  it("matches normalized ids for removal and bulk updates", () => {
    const store = new RecordStore("k", []);
    store.upsert(rec());
    store.updateMany([" one "], { status: "done" });
    expect(store.all()[0].status).toBe("done");
    store.remove(" one ");
    expect(store.all()).toHaveLength(0);
  });

  it("strips a leading BOM from optional project values", () => {
    const store = new RecordStore("k", []);
    store.upsert(rec({ project: "\uFEFFTrip" }));
    expect(store.all()[0].project).toBe("Trip");
  });
});

describe("record store no-op updates", () => {
  beforeEach(() => {
    const backing: Record<string, string> = {};
    (globalThis as any).localStorage = {
      getItem: (key: string) => (Object.prototype.hasOwnProperty.call(backing, key) ? backing[key] : null),
      setItem: (key: string, value: string) => { backing[key] = value; },
      removeItem: (key: string) => { delete backing[key]; },
    };
  });

  it("does not update timestamps when updateMany receives unchanged values", () => {
    const store = new RecordStore("k", [rec()]);
    const before = store.all()[0].updatedAt;
    store.updateMany(["one"], { status: "planned" });
    expect(store.all()[0].updatedAt).toBe(before);
  });

  it("does not notify subscribers when upserting an identical record", () => {
    const store = new RecordStore("k", []);
    let notifications = 0;
    const unsubscribe = store.subscribe(() => { notifications += 1; });
    expect(notifications).toBe(1);
    store.upsert(rec());
    expect(notifications).toBe(2);
    store.upsert({ ...rec() });
    expect(notifications).toBe(2);
    unsubscribe();
  });

  it("does not notify subscribers when replacing with identical records", () => {
    const store = new RecordStore("k", [rec()]);
    let notifications = 0;
    const unsubscribe = store.subscribe(() => { notifications += 1; });
    expect(notifications).toBe(1);
    store.replace([rec()]);
    expect(notifications).toBe(1);
    unsubscribe();
  });
});

describe("record store defensive normalization", () => {
  beforeEach(() => {
    const backing: Record<string, string> = {};
    (globalThis as any).localStorage = {
      getItem: (key: string) => (Object.prototype.hasOwnProperty.call(backing, key) ? backing[key] : null),
      setItem: (key: string, value: string) => { backing[key] = value; },
      removeItem: (key: string) => { delete backing[key]; },
    };
  });

  it("drops invalid optional field types instead of corrupting storage", () => {
    const store = new RecordStore("k", []);
    store.upsert(rec({ tags: [1, 2] as any, dependsOn: 42 as any, project: 7 as any }));
    expect(store.all()[0].tags).toBeUndefined();
    expect(store.all()[0].dependsOn).toBeUndefined();
    expect(store.all()[0].project).toBeUndefined();
  });
});
