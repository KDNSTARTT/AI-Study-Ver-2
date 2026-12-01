export interface PrivateStorageUsage {
  bytes: number;
  pendingReconciliation: boolean;
}

export class PrivateStorageError extends Error {
  constructor(readonly reason: "fileTooLarge" | "storageLimit" | "storageReconciling") {
    super({
      fileTooLarge: "Private file exceeds the per-file limit",
      storageLimit: "Private storage limit exceeded",
      storageReconciling: "Private storage reconciliation is pending",
    }[reason]);
    this.name = "PrivateStorageError";
  }
}
