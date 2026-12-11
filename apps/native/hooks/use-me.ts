import { useSyncExternalStore } from "react";

import { authClient } from "@/lib/auth-client";
import { paths } from "@/lib/query-keys";
import type { SessionStatus } from "@/lib/session-gate";
import { sessionStatus } from "@/lib/session-gate";
import { sessionGate } from "@/lib/session-store";
import type { Me } from "@/lib/types";

import { useApi } from "./use-api";

/** The session gate's state (cache restored, verified account). */
export function useSessionGate() {
	return useSyncExternalStore(
		sessionGate.subscribe,
		sessionGate.getState,
		sessionGate.getServerState
	);
}

/**
 * Signed in, signed out, or still pending (session loading or the cache owner
 * not checked yet). Pending is neither: screens show a spinner, not a
 * "Sign in" prompt, and no user query runs.
 */
export function useSessionStatus(): SessionStatus {
	const { data: session, isPending } = authClient.useSession();
	const gate = useSessionGate();
	return sessionStatus({ isPending, userId: session?.user.id ?? null }, gate);
}

/** `/api/core/me` for the signed-in user (data stays undefined when signed out). */
export function useMe() {
	const session = useSessionStatus();
	const signedIn = session.status === "signedIn";
	const me = useApi<Me>(signedIn ? paths.me : null);
	return {
		...me,
		sessionPending: session.status === "pending",
		signedIn,
	};
}

/**
 * Signed-in user id, null when signed out — and also while the session is
 * still pending (see `useSessionStatus` to tell the two apart).
 */
export function useUserId(): string | null {
	return useSessionStatus().userId;
}
