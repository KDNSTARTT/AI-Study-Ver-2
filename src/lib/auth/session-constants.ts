// Edge-safe session constants. Kept free of node:crypto so the middleware
// (edge runtime) can import the cookie name without pulling in the Node-only
// hashing in session.ts.

/** Cookie name shared by the middleware gate, the auth actions and the resolver. */
export const SESSION_COOKIE_NAME = "ai_study_session";

/** 30 days; every successful validation renews it (sliding expiry). */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
