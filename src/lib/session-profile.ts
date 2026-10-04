import { cache } from "react";

import { getDataProvider } from "@/lib/data-provider";
import type { Profile } from "@/lib/types";

/**
 * Per-request memoized profile. The app shell (sidebar identity, topbar badges)
 * and the dashboard greeting both need it, and React's `cache` collapses those
 * into a single provider call per render.
 */
export const getSessionProfile = cache((): Promise<Profile> => getDataProvider().getProfile());
