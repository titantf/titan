"use client";

import type {
	StaffEmail,
	StaffEmailResult,
	StaffEmailState,
} from "@hype/contracts/staff-email";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Tone } from "@/components/admin/kit/status-pill";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

/** The page's one query: GET /api/admin/email. */
export const EMAIL_KEY = ["admin", "email"] as const;

/** Own address: /me; an owner managing someone: /users/:id. */
export const emailPath = (userId: string | null) =>
	userId
		? `/api/admin/email/users/${userId}`
		: ("/api/admin/email/me" as const);

const STATES: Record<StaffEmailState, { label: string; tone: Tone }> = {
	active: { label: "Forwarding", tone: "good" },
	needs_sync: { label: "Forwarding is off", tone: "bad" },
	outside_only: { label: "Set up outside hype", tone: "neutral" },
	waiting: { label: "Waiting for verification", tone: "wait" },
};

export function EmailStatePill({ state }: { state: StaffEmailState }) {
	const { label, tone } = STATES[state];
	return (
		<StatusPill dot tone={tone}>
			{label}
		</StatusPill>
	);
}

/** One sentence for a toast after a change: where the address stands now. */
export function resultSentence(email: StaffEmail | null): string {
	if (!email) {
		return "Address removed";
	}
	if (email.state === "active") {
		return `${email.address} forwards to ${email.destination}`;
	}
	if (email.state === "waiting") {
		return `Saved. Forwarding starts once the link Cloudflare sent to ${email.destination} is clicked.`;
	}
	return `${email.address} is saved, but forwarding is off`;
}

/**
 * A change to staff email: runs `call`, refreshes the page's query and shows
 * `done(result)` as a toast (or the server's reason when it fails).
 */
export function useEmailChange<V = void>(
	call: (vars: V) => Promise<StaffEmailResult>,
	done: (result: StaffEmailResult) => string = (r) => resultSentence(r.email)
) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: call,
		onError: (e) => toast.error(errorMessage(e)),
		onSettled: () => queryClient.invalidateQueries({ queryKey: EMAIL_KEY }),
		onSuccess: (result) => toast.success(done(result)),
	});
}
