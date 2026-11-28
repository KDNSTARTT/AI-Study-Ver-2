"use server";

import { revalidatePath } from "next/cache";
import { getDataProvider } from "@/lib/data-provider";

export async function deleteStudyContentAction(kind: "material" | "course", id: string): Promise<boolean> {
  if (typeof id !== "string" || !id.trim() || id.length > 200 || (kind !== "material" && kind !== "course")) return false;
  try {
    const provider = getDataProvider();
    const deleted = kind === "material" ? await provider.deleteMaterial(id) : await provider.deleteCourse(id);
    if (deleted) revalidatePath("/", "layout");
    return deleted;
  } catch (error) {
    console.error("Study content deletion failed", error instanceof Error ? error.name : "");
    return false;
  }
}

export async function retryMaterialCleanupAction(): Promise<boolean> {
  try {
    const complete = await getDataProvider().retryMaterialCleanup();
    revalidatePath("/materials");
    revalidatePath("/account");
    return complete;
  } catch {
    return false;
  }
}
