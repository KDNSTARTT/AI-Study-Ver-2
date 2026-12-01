import { MAX_MATERIAL_BYTES, MAX_PRIVATE_STORAGE_BYTES } from "../constants";
import { PrivateStorageError, type PrivateStorageUsage } from "../private-storage";
import type { D1Client } from "./d1-client";

const UPLOAD_LEASE_MS = 5 * 60 * 1000;

export interface PrivateFileStorage {
  begin(key: string, contentType: string): Promise<string>;
  upload(key: string, uploadId: string, bytes: Uint8Array): Promise<void>;
  abort(key: string, uploadId: string): Promise<void>;
  delete(key: string): Promise<void>;
  size(key: string): Promise<number | null>;
}

interface Allocation {
  id: string;
  storage_path: string;
  upload_id: string | null;
}

const TOTALS = `select coalesce(sum(bytes), 0) as bytes, count(*) - count(bytes) as unresolved
  from private_file_allocations where user_id = ?`;

export class PrivateFiles {
  constructor(
    private readonly client: D1Client,
    private readonly storage: PrivateFileStorage,
    private readonly now: () => Date,
  ) {}

  async recover(userId: string): Promise<boolean> {
    await this.client.batch([
      {
        sql: `insert into private_file_allocations (id, user_id, course_id, storage_path, state)
              select id, user_id, course_id, storage_path, 'active' from materials
              where user_id = ? and type <> 'paste' and storage_path <> '' and storage_path not like 'library/%'
              on conflict(id) do nothing`,
        params: [userId],
      },
      {
        sql: `insert into private_file_allocations (id, user_id, storage_path, state)
              select id, user_id, storage_path, 'cleanup' from material_cleanup
              where user_id = ? and completed_at is null and storage_path <> '' and storage_path not like 'library/%'
              on conflict(id) do nothing`,
        params: [userId],
      },
      {
        sql: `update private_file_allocations set state = 'cleanup', lease_until = null
              where user_id = ? and state = 'reserved' and lease_until <= ?`,
        params: [userId, this.now().toISOString()],
      },
    ]);
    const legacy = await this.client.query<Allocation>(
      "select id, storage_path, upload_id from private_file_allocations where user_id = ? and bytes is null order by id",
      [userId],
    );
    for (const file of legacy) {
      try {
        const bytes = await this.storage.size(file.storage_path);
        await this.client.query(
          "update private_file_allocations set bytes = ? where user_id = ? and id = ? and bytes is null",
          [bytes ?? 0, userId, file.id],
        );
      } catch {
        console.error("Private file size reconciliation failed; it will be retried");
      }
    }
    // Advance the queue before calling R2 so a full batch of failures cannot
    // crowd out untried jobs, including when more than one request retries.
    const cleanup = await this.client.query<Allocation>(
      `update private_file_allocations set cleanup_attempts = cleanup_attempts + 1
       where user_id = ? and id in (
         select id from private_file_allocations
         where user_id = ? and state = 'cleanup' and bytes is not null
         order by cleanup_attempts, id limit 20
       )
       returning id, storage_path, upload_id`,
      [userId, userId],
    );
    for (const file of cleanup) {
      try {
        if (file.upload_id) await this.storage.abort(file.storage_path, file.upload_id);
        await this.storage.delete(file.storage_path);
        await this.client.batch([
          {
            sql: "delete from private_file_allocations where user_id = ? and id = ? and state = 'cleanup'",
            params: [userId, file.id],
          },
          {
            sql: "update material_cleanup set completed_at = ? where user_id = ? and id = ? and completed_at is null",
            params: [this.now().toISOString(), userId, file.id],
          },
        ]);
      } catch {
        console.error("Private material cleanup failed; queued for retry");
      }
    }
    return !(await this.hasCleanup(userId));
  }

  async hasCleanup(userId: string): Promise<boolean> {
    const rows = await this.client.query(
      `select 1 from private_file_allocations where user_id = ?
       and (state = 'cleanup' or (state = 'reserved' and lease_until <= ?))
       union all
       select 1 from material_cleanup where user_id = ? and completed_at is null
         and storage_path <> '' and storage_path not like 'library/%'
       limit 1`,
      [userId, this.now().toISOString(), userId],
    );
    return rows.length > 0;
  }

  async usage(userId: string): Promise<PrivateStorageUsage> {
    await this.recover(userId);
    const [total] = await this.client.query<{ bytes: number; unresolved: number }>(TOTALS, [userId]);
    return { bytes: total.bytes, pendingReconciliation: total.unresolved > 0 };
  }

  async reserve(userId: string, courseId: string, id: string, key: string, bytes: number): Promise<void> {
    if (bytes === 0 || bytes > MAX_MATERIAL_BYTES) throw new PrivateStorageError("fileTooLarge");
    await this.recover(userId);
    const [inserted, totals] = await this.client.batch([
      {
        sql: `insert into private_file_allocations (id, user_id, course_id, storage_path, bytes, state, lease_until)
              select ?, c.user_id, c.id, ?, ?, 'reserved', ?
              from courses c cross join (${TOTALS}) t
              where c.id = ? and c.user_id = ? and t.unresolved = 0 and t.bytes <= ?
              returning id`,
        params: [
          id, key, bytes, new Date(this.now().valueOf() + UPLOAD_LEASE_MS).toISOString(),
          userId, courseId, userId, MAX_PRIVATE_STORAGE_BYTES - bytes,
        ],
      },
      { sql: TOTALS, params: [userId] },
    ]);
    if (inserted.length) return;
    const total = totals[0] as { bytes: number; unresolved: number };
    if (total.unresolved > 0) throw new PrivateStorageError("storageReconciling");
    if (total.bytes + bytes > MAX_PRIVATE_STORAGE_BYTES) throw new PrivateStorageError("storageLimit");
    throw new Error(`Parent course not found: ${courseId}`);
  }

  async upload(userId: string, id: string, key: string, contentType: string, bytes: Uint8Array): Promise<string> {
    const uploadId = await this.storage.begin(key, contentType);
    // Persist the R2 upload ID before sending parts or a possible completion.
    // If recovery removed the reservation during initiation, this ID cannot publish.
    const attached = await this.client.query(
      `update private_file_allocations set upload_id = ?
       where user_id = ? and id = ? and state = 'reserved' and upload_id is null returning id`,
      [uploadId, userId, id],
    );
    if (attached.length === 0) {
      await this.storage.abort(key, uploadId);
      throw new Error("Private upload reservation is no longer active");
    }
    await this.storage.upload(key, uploadId, bytes);
    return uploadId;
  }

  async abandon(userId: string, id: string): Promise<void> {
    await this.client.query(
      `update private_file_allocations set state = 'cleanup', lease_until = null
       where user_id = ? and id = ? and state = 'reserved'`,
      [userId, id],
    );
  }
}
