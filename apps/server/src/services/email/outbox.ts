// Player email pipeline (core): `enqueueEmail` decides whether a player gets a
// mail and writes one outbox row per idempotency key; `dispatchEmails`
// (the email-send job, and right after an enqueue) claims due rows, renders
// them with the templates and hands them to useSend. Delivery is at least
// once to useSend, which drops a repeat of the same idempotency key. A row can
// wait for hours while useSend is away, so who gets it is decided again then.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import {
	EmailAddressModel,
	EmailOutboxModel,
	type mongoose,
	ProfileModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { ENV } from "../../env.server";
import { EMAIL_UNSUBSCRIBE_PATH } from "../../lib/http";
import { logEvent } from "../../lib/request-log";
import { absoluteSiteUrl } from "../../lib/site";
import { type EmailSendConfig, emailSendConfig } from "./config";
import { alertFailedEmails } from "./failed-alert";
import { emailKindAllowed, unsubscribeTargetFor } from "./prefs";
import { renderEmail } from "./templates";
import { EmailDataError } from "./templates/registry";
import { unsubscribeToken } from "./tokens";
import {
	ADDRESS_GIVEN_KINDS,
	type EmailUnsubscribeTarget,
	type EnqueueEmailInput,
	type EnqueueEmailResult,
	FORGET_AFTER_SEND_KINDS,
	SEND_FIRST_KINDS,
} from "./types";
import { type SendResult, sendWithUseSend } from "./usesend";

/** Tries per email before it is marked failed. */
export const MAX_ATTEMPTS = 6;
/** Wait before try n+1 (minutes): 1, 5, 15, 60, 240. */
const BACKOFF_MINUTES = [1, 5, 15, 60, 240] as const;
/** A claimed row nobody finished in this time is claimed again. */
const LEASE_MS = 2 * 60_000;
/** Rows sent per dispatch run. */
const DISPATCH_BATCH = 50;

const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isEmailAddress = (value: string): boolean =>
	value.length <= 254 && ADDRESS.test(value);

export const normalizeAddress = (address: string): string =>
	address.trim().toLowerCase();

/**
 * Unsubscribe links of one switch (a mail group or a notification
 * category): `page` (the footer link, a page with a confirm button) and
 * `oneClick` (the List-Unsubscribe header; mail providers POST it, RFC 8058).
 */
export function unsubscribeUrls(
	userId: string,
	category: EmailUnsubscribeTarget
) {
	const t = encodeURIComponent(
		unsubscribeToken(ENV.BETTER_AUTH_SECRET, userId, category)
	);
	return {
		oneClick: absoluteSiteUrl(`${EMAIL_UNSUBSCRIBE_PATH}?t=${t}`),
		page: absoluteSiteUrl(`/email/unsubscribe?t=${t}`),
	};
}

/**
 * The verified contact address of a player, or why there is none. Only an
 * address confirmed with a code gets mail; changing the address in Settings
 * makes it unconfirmed again.
 */
export async function deliveryAddress(
	userId: string
): Promise<
	| { address: string; ok: true; optIn: string[]; optOut: string[] }
	| { ok: false; reason: "no-address" | "unverified" }
> {
	const [profile, state] = await Promise.all([
		ProfileModel.findOne({ userId })
			.select({ contactEmail: 1 })
			.lean<{ contactEmail?: string }>(),
		EmailAddressModel.findOne({ userId })
			.select({ address: 1, optIn: 1, optOut: 1, verifiedAt: 1 })
			.lean<{
				address?: string;
				optIn?: string[];
				optOut?: string[];
				verifiedAt?: Date;
			}>(),
	]);
	const address = normalizeAddress(profile?.contactEmail ?? "");
	if (!isEmailAddress(address)) {
		return { ok: false, reason: "no-address" };
	}
	if (!(state?.verifiedAt && state.address === address)) {
		return { ok: false, reason: "unverified" };
	}
	return {
		address,
		ok: true,
		optIn: state.optIn ?? [],
		optOut: state.optOut ?? [],
	};
}

/**
 * Send what is due now, and tell staff when an email failed for good. The first
 * try is nearly always this one, so the job does not see such a failure.
 */
export async function dispatchAndTell(
	options: DispatchOptions = {},
	tell = alertFailedEmails
): Promise<DispatchStats> {
	const stats = await dispatchEmails(options);
	await tell(stats.failed);
	return stats;
}

let dispatchRunning: Promise<unknown> | null = null;

/** Send what is due now, in the background (one run at a time per process). */
export function dispatchSoon(): void {
	if (dispatchRunning || ENV.NODE_ENV === "test") {
		return;
	}
	dispatchRunning = dispatchAndTell()
		.catch((error: unknown) =>
			logEvent("warn", { action: "email.dispatch_failed" }, error)
		)
		.finally(() => {
			dispatchRunning = null;
		});
}

/** The pipeline's enqueue (registered with queue.ts at boot). */
export async function enqueueEmail(
	input: EnqueueEmailInput,
	{ config = emailSendConfig() }: { config?: EmailSendConfig | null } = {}
): Promise<EnqueueEmailResult> {
	if (!config) {
		return { reason: "disabled", status: "skipped" };
	}
	let to: string;
	if (ADDRESS_GIVEN_KINDS.has(input.kind)) {
		to = normalizeAddress(input.to ?? "");
		if (!isEmailAddress(to)) {
			return { reason: "no-address", status: "skipped" };
		}
	} else {
		const target = await deliveryAddress(input.userId);
		if (!target.ok) {
			return { reason: target.reason, status: "skipped" };
		}
		if (!emailKindAllowed(target, input.kind)) {
			return { reason: "opted-out", status: "skipped" };
		}
		to = target.address;
	}
	try {
		await EmailOutboxModel.create({
			data: input.data,
			idempotencyKey: input.idempotencyKey,
			kind: input.kind,
			to,
			userId: input.userId,
		});
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return { status: "duplicate" };
		}
		throw error;
	}
	dispatchSoon();
	return { status: "queued" };
}

interface OutboxRow {
	_id: mongoose.Types.ObjectId;
	attempts: number;
	createdAt: Date;
	data: Record<string, unknown>;
	idempotencyKey: string;
	kind: EnqueueEmailInput["kind"];
	to: string;
	userId: mongoose.Types.ObjectId;
}

export interface DispatchStats {
	failed: number;
	retried: number;
	sent: number;
}

export interface DispatchOptions {
	config?: EmailSendConfig | null;
	fetchImpl?: typeof fetch;
	signal?: AbortSignal;
}

/** Claim the oldest due row of `only`: queued and due, or a lapsed lease. */
async function claimOf(
	only: { kind?: { $in: string[] } },
	now: Date
): Promise<OutboxRow | null> {
	return await EmailOutboxModel.findOneAndUpdate(
		{
			...only,
			$or: [
				{ nextAttemptAt: { $lte: now }, status: "queued" },
				{ lockedUntil: { $lte: now }, status: "sending" },
			],
		},
		{
			$inc: { attempts: 1 },
			$set: {
				lockedUntil: new Date(now.getTime() + LEASE_MS),
				status: "sending",
			},
		},
		{ returnDocument: "after", sort: { nextAttemptAt: 1 } }
	).lean<OutboxRow>();
}

/** Claim one due row, a code or sign-in link before any other mail. */
async function claim(now: Date): Promise<OutboxRow | null> {
	return (
		(await claimOf({ kind: { $in: [...SEND_FIRST_KINDS] } }, now)) ??
		(await claimOf({}, now))
	);
}

/**
 * Where a claimed row goes now, or null when it may not go out any more: the
 * player switched this mail off or took the address away since it was queued.
 */
async function recipientNow(row: OutboxRow): Promise<string | null> {
	if (ADDRESS_GIVEN_KINDS.has(row.kind)) {
		return row.to;
	}
	const target = await deliveryAddress(String(row.userId));
	return target.ok && emailKindAllowed(target, row.kind)
		? target.address
		: null;
}

/** Forget a row that may not go out any more, as if it was never queued. */
async function drop(row: OutboxRow): Promise<void> {
	await EmailOutboxModel.deleteOne({ _id: row._id });
	logEvent("info", {
		action: "email.dropped",
		email: { attempts: row.attempts, kind: row.kind },
	});
}

/**
 * True once the code or link in a mail no longer works. The tries go on for
 * hours, the code for minutes: such a mail would only send the player to a
 * dead link.
 */
const codeExpired = ({ createdAt, data }: OutboxRow, now: Date): boolean =>
	typeof data.expiresInMinutes === "number" &&
	createdAt.getTime() + data.expiresInMinutes * 60_000 <= now.getTime();

/** Render a row and hand it to useSend, unless its code has run out. */
async function deliver(
	row: OutboxRow,
	to: string,
	config: EmailSendConfig,
	{ fetchImpl, signal }: DispatchOptions
): Promise<SendResult> {
	if (codeExpired(row, new Date())) {
		return { error: "code or link expired", ok: false, retry: false };
	}
	const { headers, mail } = await render(row);
	return await sendWithUseSend(
		config,
		{
			headers,
			html: mail.html,
			idempotencyKey: row.idempotencyKey,
			subject: mail.subject,
			text: mail.text,
			to,
		},
		{ fetchImpl, signal }
	);
}

async function render(row: OutboxRow) {
	const target = unsubscribeTargetFor(row.kind);
	const userId = String(row.userId);
	const profile = await ProfileModel.findOne({ userId })
		.select({ name: 1 })
		.lean<{ name?: string }>();
	const links = target ? unsubscribeUrls(userId, target) : null;
	const mail = renderEmail(row.kind, row.data, {
		locale: "en",
		name: plainPlayerName(profile?.name).slice(0, 64),
		unsubscribeUrl: links?.page ?? null,
	});
	const headers: Record<string, string> = links
		? {
				"List-Unsubscribe": `<${links.oneClick}>`,
				"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
			}
		: {};
	return { headers, mail };
}

async function finish(row: OutboxRow, result: SendResult, now: Date) {
	const forget = FORGET_AFTER_SEND_KINDS.has(row.kind);
	if (result.ok && forget) {
		await EmailOutboxModel.deleteOne({ _id: row._id });
		return "sent" as const;
	}
	if (result.ok) {
		await EmailOutboxModel.updateOne(
			{ _id: row._id },
			{
				$set: {
					lastError: null,
					lockedUntil: null,
					providerId: result.providerId,
					sentAt: now,
					status: "sent",
				},
			}
		);
		return "sent" as const;
	}
	const giveUp = !result.retry || row.attempts >= MAX_ATTEMPTS;
	const waitMinutes =
		BACKOFF_MINUTES[Math.min(row.attempts, BACKOFF_MINUTES.length) - 1] ?? 1;
	if (giveUp && forget) {
		await EmailOutboxModel.deleteOne({ _id: row._id });
	} else {
		await EmailOutboxModel.updateOne(
			{ _id: row._id },
			{
				$set: {
					lastError: result.error,
					lockedUntil: null,
					nextAttemptAt: new Date(now.getTime() + waitMinutes * 60_000),
					status: giveUp ? "failed" : "queued",
				},
			}
		);
	}
	logEvent(giveUp ? "error" : "warn", {
		action: giveUp ? "email.send_failed" : "email.send_retry",
		email: { attempts: row.attempts, kind: row.kind },
		reason: result.error,
	});
	return giveUp ? ("failed" as const) : ("retried" as const);
}

/** Send every due outbox row (up to a batch). */
export async function dispatchEmails({
	config = emailSendConfig(),
	fetchImpl,
	signal,
}: DispatchOptions = {}): Promise<DispatchStats> {
	const stats: DispatchStats = { failed: 0, retried: 0, sent: 0 };
	if (!config) {
		return stats;
	}
	for (let i = 0; i < DISPATCH_BATCH && !signal?.aborted; i += 1) {
		const now = new Date();
		// biome-ignore lint/performance/noAwaitInLoops: one claimed row at a time (lease)
		const row = await claim(now);
		if (!row) {
			break;
		}
		let result: SendResult;
		try {
			const to = await recipientNow(row);
			if (!to) {
				await drop(row);
				continue;
			}
			result = await deliver(row, to, config, { fetchImpl, signal });
		} catch (error) {
			result = {
				error:
					error instanceof EmailDataError
						? `template data: ${error.message}`
						: `render: ${error instanceof Error ? error.message : String(error)}`,
				ok: false,
				retry: !(error instanceof EmailDataError),
			};
		}
		stats[await finish(row, result, new Date())] += 1;
	}
	return stats;
}
