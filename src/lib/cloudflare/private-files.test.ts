import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { MAX_PRIVATE_STORAGE_BYTES } from "../constants";
import { D1Client } from "./d1-client";
import { createD1DataProvider } from "./provider";
import { createTestDb, sqliteTransport } from "./sqlite-testing";

let db: ReturnType<typeof createTestDb>;
let clock: Date;
const objects = new Map<string, number>();
const open = new Set<string>();
const storage = {
  begin: vi.fn(async (key: string) => { open.add(key); return key; }),
  upload: vi.fn(async (key: string, uploadId: string, bytes: Uint8Array) => {
    if (!open.delete(uploadId)) throw new Error("Fenced upload");
    objects.set(key, bytes.byteLength);
  }),
  abort: vi.fn(async (_key: string, uploadId: string) => { open.delete(uploadId); }),
  delete: vi.fn(async (key: string) => { objects.delete(key); }),
  size: vi.fn(async (key: string) => objects.get(key) ?? null),
};

function provider(userId = "a") {
  return createD1DataProvider({
    client: new D1Client({ accountId: "test", databaseId: "test", apiToken: "test" }, sqliteTransport(db)),
    resolveUser: async () => ({ userId, displayName: userId }),
    privateStorage: storage,
    uploadMaterialFile: async (key, bytes) => { objects.set(key, bytes.byteLength); },
    now: () => clock,
  });
}

beforeEach(() => {
  db = createTestDb();
  clock = new Date("2026-11-27T10:00:00Z");
  objects.clear();
  open.clear();
  vi.clearAllMocks();
  db.exec(`insert into courses (id, user_id, name, exam_date, created_at)
           values ('a-course','a','Course','','2026-01-01'), ('a-other','a','Other course','','2026-01-01'),
                  ('b-course','b','Other account','','2026-01-01')`);
});
afterEach(() => db.close());

const file = (bytes: number, courseId = "a-course") => ({
  courseId, name: "Notes.pdf", type: "pdf" as const, fileBytes: new Uint8Array(bytes),
});
const used = async (userId = "a") => (await provider(userId).getPrivateStorageUsage()).bytes;
const expire = () => { clock = new Date(clock.valueOf() + 60 * 60 * 1000); };

it("reaches later cleanup jobs even when a full earlier batch keeps failing", async () => {
  const add = db.prepare(`insert into private_file_allocations (id,user_id,storage_path,bytes,state)
    values (?, 'a', ?, 1, 'cleanup')`);
  for (let i = 0; i <= 20; i++) {
    const id = String(i).padStart(2, "0");
    add.run(id, `a/${id}`);
    objects.set(`a/${id}`, 1);
  }
  const remove = storage.delete.getMockImplementation()!;
  storage.delete.mockImplementation(async (key) => {
    if (key !== "a/20") throw new Error("Temporary failure");
    objects.delete(key);
  });
  try {
    expect(await provider().retryMaterialCleanup()).toBe(false);
    expect(storage.delete).toHaveBeenCalledTimes(20);
    expect(await provider().retryMaterialCleanup()).toBe(false);
    expect(storage.delete).toHaveBeenCalledWith("a/20");
    expect(objects.size).toBe(20);
  } finally {
    storage.delete.mockImplementation(remove);
  }
  expect(await provider().retryMaterialCleanup()).toBe(true);
  expect(await used()).toBe(0);
});

it("releases a lost initiation response without sending any multipart data", async () => {
  storage.begin.mockImplementationOnce(async (key) => {
    open.add(key);
    throw new Error("Initiation response lost");
  });
  await expect(provider().createMaterial(file(5))).rejects.toThrow("Initiation response lost");
  expect(storage.upload).not.toHaveBeenCalled();
  expect(await provider().retryMaterialCleanup()).toBe(true);
  expect(storage.abort).not.toHaveBeenCalled();
  expect(await used()).toBe(0);
  expect(objects.size).toBe(0);
  // The empty, unidentified multipart session is left to the bucket lifecycle.
  expect(open.size).toBe(1);
});

it("reserves exact bytes across files and isolates one account from another", async () => {
  const a = provider();
  await a.createMaterial(file(20 * 1024 * 1024));
  await a.createMaterial(file(10 * 1024 * 1024 - 1, "a-other"));
  expect(await used()).toBe(MAX_PRIVATE_STORAGE_BYTES - 1);
  await a.createMaterial(file(1));
  expect(await used()).toBe(MAX_PRIVATE_STORAGE_BYTES);
  await expect(a.createMaterial(file(1))).rejects.toThrow(/limit/i);
  expect(storage.begin).toHaveBeenCalledTimes(3);
  await expect(a.createMaterial(file(21 * 1024 * 1024))).rejects.toThrow(/file/i);
  await a.createMaterial({ courseId: "a-course", name: "Paste", type: "paste", text: "Notes", sizeBytes: 5000 });
  db.exec(`insert into schools (id,name) values ('school','School');
           insert into subjects (id,name) values ('subject','Subject')`);
  await a.createLibraryDocument({
    title: "Shared copy", schoolId: "school", subjectId: "subject", type: "txt",
    fileBytes: new Uint8Array([1]), contentType: "text/plain", fileHash: "published",
    rawText: "Shared notes", wordCount: 2,
  });
  expect([...objects.keys()].filter((key) => key.startsWith("library/"))).toHaveLength(1);
  await expect(a.createMaterial(file(1, "b-course"))).rejects.toThrow(/parent course/i);
  await provider("b").createMaterial(file(1, "b-course"));
  expect(await used("b")).toBe(1);
  expect(await used()).toBe(MAX_PRIVATE_STORAGE_BYTES);
});

it("counts an in-flight reservation and rejects a simultaneous upload beyond the limit", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  storage.begin.mockImplementationOnce(async (key) => {
    entered.resolve();
    await release.promise;
    open.add(key);
    return key;
  });
  const first = provider().createMaterial(file(20 * 1024 * 1024));
  await entered.promise;
  expect(await used()).toBe(20 * 1024 * 1024);
  await expect(provider().createMaterial(file(11 * 1024 * 1024))).rejects.toThrow(/limit/i);
  release.resolve();
  await first;
  expect(await used()).toBe(20 * 1024 * 1024);
});

it("cannot upload a part if initiation returns after recovery already released the lease", async () => {
  const started = Promise.withResolvers<string>();
  const resume = Promise.withResolvers<void>();
  storage.begin.mockImplementationOnce(async (key) => {
    started.resolve(key);
    await resume.promise;
    open.add(key);
    return key;
  });
  const pending = provider().createMaterial(file(3));
  const rejected = expect(pending).rejects.toThrow(/reservation/);
  const key = await started.promise;
  expect(await used()).toBe(3);
  expire();
  expect(await provider().retryMaterialCleanup()).toBe(true);
  expect(await used()).toBe(0);
  resume.resolve();
  await rejected;
  expect(storage.upload).not.toHaveBeenCalled();
  expect(storage.abort).toHaveBeenCalledWith(key, key);
  expect(objects.has(key)).toBe(false);
});

it("recovers both interrupted D1/R2 gaps, fences a delayed completion and converges on retry", async () => {
  const started = Promise.withResolvers<string>();
  const resume = Promise.withResolvers<void>();
  const finish = storage.upload.getMockImplementation()!;
  storage.upload.mockImplementationOnce(async (key, id, bytes) => {
    started.resolve(key);
    await resume.promise;
    await finish(key, id, bytes);
  });
  const pending = provider().createMaterial(file(4));
  const rejected = expect(pending).rejects.toThrow();
  const lateKey = await started.promise;
  db.exec(`insert into private_file_allocations (id,user_id,course_id,storage_path,bytes,state,lease_until,upload_id) values
    ('pre','a','a-course','a/pre',7,'reserved','2026-11-27T10:05:00Z',null),
    ('post','a','a-course','a/post',11,'reserved','2026-11-27T10:05:00Z','finished-id')`);
  objects.set("a/post", 11);
  expect(await used()).toBe(22);
  expire();
  expect(await provider().retryMaterialCleanup()).toBe(true);
  expect(await used()).toBe(0);
  resume.resolve();
  await rejected;
  expect(objects.has(lateKey)).toBe(false);
  expect(objects.has("a/post")).toBe(false);
  expect(await provider().retryMaterialCleanup()).toBe(true);
  expect(await used()).toBe(0);
});

it("keeps a deleted course's charge through transient cleanup failure", async () => {
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const finish = storage.upload.getMockImplementation()!;
  storage.upload.mockImplementationOnce(async (key, id, bytes) => {
    entered.resolve();
    await resume.promise;
    await finish(key, id, bytes);
  });
  const pending = provider().createMaterial(file(4));
  const rejected = expect(pending).rejects.toThrow();
  await entered.promise;
  storage.delete.mockRejectedValue(new Error("temporarily unavailable"));
  expect(await provider().deleteCourse("a-course")).toBe(true);
  expect(await used()).toBe(4);
  expect(await provider("b").retryMaterialCleanup()).toBe(true);
  resume.resolve();
  await rejected;
  storage.delete.mockImplementation(async (key) => { objects.delete(key); });
  expect(await provider().retryMaterialCleanup()).toBe(true);
  expect(await used()).toBe(0);
});

it("reconciles active and queued legacy sizes without treating a transient HEAD error as absence", async () => {
  db.exec(`insert into materials (id,user_id,course_id,name,type,storage_path,uploaded_at) values
    ('present','a','a-course','AI notes','pdf','a/present','2026-01-01'),
    ('missing','a','a-course','Missing','pdf','a/missing','2026-01-01'),
    ('library','a','a-course','Library','pdf','library/shared','2026-01-01');
    insert into material_cleanup (id,user_id,storage_path) values ('old-cleanup','a','a/queue');`);
  objects.set("a/present", MAX_PRIVATE_STORAGE_BYTES + 1);
  objects.set("a/queue", 9);
  objects.set("library/shared", 1000);
  storage.size.mockImplementation(async (key) => {
    if (key === "a/present") throw new Error("R2 temporarily unavailable");
    return objects.get(key) ?? null;
  });
  storage.delete.mockRejectedValue(new Error("try again"));
  expect(await provider().getPrivateStorageUsage()).toEqual({ bytes: 9, pendingReconciliation: true });
  await expect(provider().createMaterial(file(1))).rejects.toThrow(/reconcil/i);
  storage.size.mockImplementation(async (key) => objects.get(key) ?? null);
  expect(await provider().getPrivateStorageUsage()).toEqual({ bytes: MAX_PRIVATE_STORAGE_BYTES + 10, pendingReconciliation: false });
  await expect(provider().createMaterial(file(1))).rejects.toThrow(/limit/i);
  expect(objects.has("a/present")).toBe(true);
  expect(storage.size).not.toHaveBeenCalledWith("library/shared");
  storage.delete.mockImplementation(async (key) => { objects.delete(key); });
  expect(await provider().retryMaterialCleanup()).toBe(true);
  expect(await used()).toBe(MAX_PRIVATE_STORAGE_BYTES + 1);
});

it("seeds pending legacy allocations once and leaves already completed cleanup and shared keys out", async () => {
  db.exec(`drop table private_file_allocations;
    insert into materials (id,user_id,course_id,name,type,storage_path,uploaded_at) values
      ('old','a','a-course','Old','pdf','a/old','2026-01-01'),
      ('paste','a','a-course','Paste','paste',null,'2026-01-01'),
      ('shared','a','a-course','Shared','pdf','library/shared','2026-01-01');
    insert into material_cleanup (id,user_id,storage_path,completed_at) values
      ('waiting','a','a/waiting',null), ('done','a','a/done','2026-01-01');`);
  const migration = readFileSync(new URL("../../../cloudflare/d1/upgrade-phase10-task9.sql", import.meta.url), "utf8");
  db.exec(migration);
  expect(db.prepare("select id,bytes,state from private_file_allocations order by id").all()).toEqual([
    { id: "old", bytes: null, state: "active" },
    { id: "waiting", bytes: null, state: "cleanup" },
  ]);
  objects.set("a/old", 13);
  objects.set("a/waiting", 1);
  expect(await used()).toBe(13);
  db.exec(migration);
  expect(db.prepare("select id,bytes,state from private_file_allocations").all()).toEqual([
    { id: "old", bytes: 13, state: "active" },
  ]);
});
