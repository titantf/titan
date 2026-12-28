// The ticket part of the bot's backend API (POST /api/discord/bot/tickets).
import { z } from "zod";

import type { Call } from "../backend-game";

export const TICKET_KINDS = ["bug", "ticket"] as const;
export type TicketKind = (typeof TICKET_KINDS)[number];

/** A file as Discord describes it; the backend fetches it from `url`. */
export interface TicketFile {
	name: string;
	size: number;
	url: string;
}

export interface TicketInput {
	/** A bug report only: steps or links. */
	details?: string;
	files: TicketFile[];
	kind: TicketKind;
	message: string;
	/** A ticket only. */
	subject?: string;
}

const answerSchema = z.object({
	/** Files that were left out, and why. */
	skipped: z.array(
		z.object({
			name: z.string(),
			reason: z.enum(["download", "size", "type"]),
		})
	),
	status: z.enum(["opened", "banned", "not_linked", "rate_limited"]),
	ticket: z.object({ number: z.number(), url: z.url() }).nullable(),
});
export type TicketAnswer = z.infer<typeof answerSchema>;

export interface TicketBackend {
	/** Open a ticket for the website account linked to this Discord account. */
	openTicket: (discordId: string, input: TicketInput) => Promise<TicketAnswer>;
}

/** Waits before the second and third try of one ticket. */
export const TICKET_RETRY_MS = [2000, 5000] as const;

/**
 * Worth another try with the same key: no answer (timeout, connection lost),
 * still running (409), busy (429) or down (5xx). A BackendError without a
 * status is one that got no answer.
 */
function retryable(error: unknown): boolean {
	const status =
		error instanceof Error && "status" in error ? error.status : null;
	return (
		status === null ||
		status === 409 ||
		status === 429 ||
		(typeof status === "number" && status >= 500)
	);
}

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

export const ticketBackend = (
	call: Call,
	wait: (ms: number) => Promise<void> = sleep
): TicketBackend => ({
	async openTicket(discordId, input) {
		// One key for every try, so a retry after a timeout never opens a
		// second ticket: the backend answers it with the first one (#804).
		const idempotencyKey = crypto.randomUUID();
		const attempt = async (tried: number): Promise<TicketAnswer> => {
			try {
				return await call("POST", "/tickets", answerSchema, {
					body: input,
					discordId,
					idempotencyKey,
				});
			} catch (error) {
				const delay = TICKET_RETRY_MS[tried];
				if (delay === undefined || !retryable(error)) {
					throw error;
				}
				await wait(delay);
				return attempt(tried + 1);
			}
		};
		return await attempt(0);
	},
});
