// Expo push sender: chunking, ticket bookkeeping and token pruning.
// Messages carry only a fixed per-type title/body (content.ts) and routing
// data (`PushData`): never balances, ids of other users, steam ids or
// anything else personal.
import type { PushData } from "@hype/contracts/push";
import { PUSH_ANDROID_CHANNEL } from "@hype/contracts/push";
import type { mongoose } from "@hype/db";
import { PushTicketModel, PushTokenModel } from "@hype/db";
import { log } from "evlog";
import type {
	ExpoPushMessage,
	ExpoPushReceipt,
	ExpoPushTicket,
} from "expo-server-sdk";
import { Expo } from "expo-server-sdk";

import { ENV } from "../../env.server";

/** The part of the Expo SDK client the sender uses (mocked in tests). */
export interface PushClient {
	chunkPushNotificationReceiptIds: (ids: string[]) => string[][];
	chunkPushNotifications: (messages: ExpoPushMessage[]) => ExpoPushMessage[][];
	getPushNotificationReceiptsAsync: (
		ids: string[]
	) => Promise<Record<string, ExpoPushReceipt>>;
	sendPushNotificationsAsync: (
		messages: ExpoPushMessage[]
	) => Promise<ExpoPushTicket[]>;
}

let client: PushClient | null = null;

/** Lazily created Expo client (auth token from `EXPO_ACCESS_TOKEN` when set). */
export function getPushClient(): PushClient {
	client ??= new Expo({
		maxConcurrentRequests: 4,
		...(ENV.EXPO_ACCESS_TOKEN ? { accessToken: ENV.EXPO_ACCESS_TOKEN } : {}),
	});
	return client;
}

export const isPushEnabled = (): boolean => ENV.PUSH_ENABLED !== false;

const TITLE_MAX = 80;
const BODY_MAX = 178;

const clip = (text: string, max: number) => {
	const clean = text.replace(/\s+/gu, " ").trim();
	return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

/** One push to every device of one user. */
export interface OutgoingPush {
	body: string;
	/** Collapse key: a newer push with the same id replaces the older one. */
	collapseId?: string;
	data: PushData;
	title: string;
	tokens: string[];
}

export interface SendStats {
	/** Chunks whose HTTP request failed (messages dropped, logged). */
	failedChunks: number;
	/** Messages handed to Expo. */
	messages: number;
	/** Tokens deleted because Expo said `DeviceNotRegistered`. */
	pruned: number;
	/** Tickets with another error (logged). */
	ticketErrors: number;
	/** Tickets accepted (receipts checked later). */
	tickets: number;
}

/** Build the Expo messages (one per device token). */
export function toExpoMessages(pushes: OutgoingPush[]): ExpoPushMessage[] {
	const messages: ExpoPushMessage[] = [];
	for (const push of pushes) {
		const title = clip(push.title, TITLE_MAX);
		const body = clip(push.body, BODY_MAX);
		for (const to of new Set(push.tokens)) {
			messages.push({
				body,
				channelId: PUSH_ANDROID_CHANNEL,
				data: { ...push.data },
				priority: "high",
				sound: "default",
				title,
				to,
				// Stale alerts are worthless: drop after 6 h if the device is offline.
				ttl: 6 * 3600,
				...(push.collapseId
					? { collapseId: push.collapseId, tag: push.collapseId }
					: {}),
			});
		}
	}
	return messages;
}

/** A token Expo reported dead, and when: a registration after that wins. */
export interface DeadToken {
	/** Only rows not re-registered since (`lastUsedAt` at or before this) are deleted. */
	before: Date;
	token: string;
}

/**
 * Delete device tokens Expo no longer accepts (any owner). A device that
 * re-registered the same token after the push was sent (the app upserts on
 * every start) keeps its row: a late receipt must not delete a live device.
 */
export async function pruneTokens(dead: DeadToken[]): Promise<number> {
	if (dead.length === 0) {
		return 0;
	}
	const result = await PushTokenModel.deleteMany({
		$or: dead.map(({ before, token }) => ({
			lastUsedAt: { $lte: before },
			token,
		})),
	});
	return result.deletedCount;
}

/** One message and the ticket Expo answered for it. */
interface SentMessage {
	message: ExpoPushMessage;
	ticket: ExpoPushTicket;
}

/** Expo refuses a request that mixes tokens of several projects. */
const MIXED_PROJECTS = "PUSH_TOO_MANY_EXPERIENCE_IDS";

/**
 * When Expo rejected a chunk because it mixed projects (e.g. a token from a
 * dev build or another Expo app), split it by the project `details` names:
 * one group per project, plus the messages Expo did not list. Null for any
 * other error.
 */
export function splitByExperience(
	chunk: ExpoPushMessage[],
	error: unknown
): ExpoPushMessage[][] | null {
	const { code, details } = (error ?? {}) as {
		code?: unknown;
		details?: unknown;
	};
	if (code !== MIXED_PROJECTS || !details || typeof details !== "object") {
		return null;
	}
	const groupOf = new Map<string, number>();
	const groups: ExpoPushMessage[][] = [];
	for (const tokens of Object.values(details as Record<string, unknown>)) {
		if (!Array.isArray(tokens)) {
			continue;
		}
		const index = groups.push([]) - 1;
		for (const token of tokens) {
			if (typeof token === "string") {
				groupOf.set(token, index);
			}
		}
	}
	const rest: ExpoPushMessage[] = [];
	for (const message of chunk) {
		const to = typeof message.to === "string" ? message.to : "";
		const index = groupOf.get(to);
		if (index === undefined) {
			rest.push(message);
		} else {
			groups[index]?.push(message);
		}
	}
	const out = [...groups, rest].filter((group) => group.length > 0);
	return out.length > 1 ? out : null;
}

const errorMessage = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

/** Send one chunk; a chunk that mixes projects is resent once per project. */
async function sendChunk(
	chunk: ExpoPushMessage[],
	pushClient: PushClient,
	stats: SendStats
): Promise<SentMessage[]> {
	const pair = (group: ExpoPushMessage[], tickets: ExpoPushTicket[]) =>
		group.flatMap((message, index) => {
			const ticket = tickets[index];
			return ticket ? [{ message, ticket }] : [];
		});
	try {
		const tickets = await pushClient.sendPushNotificationsAsync(chunk);
		stats.messages += chunk.length;
		return pair(chunk, tickets);
	} catch (error) {
		const groups = splitByExperience(chunk, error);
		if (!groups) {
			stats.failedChunks += 1;
			log.error({
				error: errorMessage(error),
				push: { action: "send", chunk: chunk.length },
			});
			return [];
		}
		log.warn({
			push: {
				action: "split-projects",
				chunk: chunk.length,
				groups: groups.length,
			},
		});
		const out: SentMessage[] = [];
		for (const group of groups) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one request per project, in order
				const tickets = await pushClient.sendPushNotificationsAsync(group);
				stats.messages += group.length;
				out.push(...pair(group, tickets));
			} catch (groupError) {
				stats.failedChunks += 1;
				log.error({
					error: errorMessage(groupError),
					push: { action: "send", chunk: group.length },
				});
			}
		}
		return out;
	}
}

/**
 * Send pushes in Expo-sized chunks (≤ 100 messages each, sequentially so one
 * process never bursts past Expo's per-project rate). Accepted tickets are
 * stored for the receipts job; `DeviceNotRegistered` tokens are pruned now.
 * A chunk Expo refuses because it mixes projects is split and resent, so one
 * foreign token never drops everyone else's pushes.
 */
export async function sendPushes(
	pushes: OutgoingPush[],
	pushClient: PushClient = getPushClient()
): Promise<SendStats> {
	const stats: SendStats = {
		failedChunks: 0,
		messages: 0,
		pruned: 0,
		ticketErrors: 0,
		tickets: 0,
	};
	const messages = toExpoMessages(pushes);
	if (messages.length === 0) {
		return stats;
	}
	const startedAt = new Date();
	const dead: DeadToken[] = [];
	const accepted: { receiptId: string; token: string }[] = [];
	for (const chunk of pushClient.chunkPushNotifications(messages)) {
		// biome-ignore lint/performance/noAwaitInLoops: chunks go out one at a time on purpose (Expo rate limits per project)
		const sent = await sendChunk(chunk, pushClient, stats);
		for (const { message, ticket } of sent) {
			const token = message.to;
			if (typeof token !== "string") {
				continue;
			}
			if (ticket.status === "ok") {
				accepted.push({ receiptId: ticket.id, token });
				continue;
			}
			if (ticket.details?.error === "DeviceNotRegistered") {
				dead.push({ before: startedAt, token });
				continue;
			}
			stats.ticketErrors += 1;
			log.warn({
				push: {
					action: "ticket",
					error: ticket.details?.error ?? "unknown",
					message: ticket.message,
				},
			});
		}
	}
	stats.tickets = accepted.length;
	if (accepted.length > 0) {
		await PushTicketModel.insertMany(accepted, { ordered: false }).catch(
			(error: unknown) => {
				// Duplicate receipt ids are harmless; anything else is only logged.
				log.warn({
					error: errorMessage(error),
					push: { action: "store-tickets" },
				});
			}
		);
	}
	stats.pruned = await pruneTokens(dead);
	return stats;
}

export interface ReceiptStats {
	checked: number;
	errors: number;
	/** Tickets dropped unanswered after RECEIPT_GIVE_UP_MS. */
	expired: number;
	pending: number;
	pruned: number;
}

/** Receipts are fetched once Expo had time to hand the message over (≥ 15 min). */
export const RECEIPT_DELAY_MS = 15 * 60_000;
/**
 * A ticket still unanswered this long after sending is dropped instead of
 * being retried at the front of the queue forever.
 */
export const RECEIPT_GIVE_UP_MS = 6 * 3_600_000;
const RECEIPT_PAGE = 3000;

interface TicketRow {
	_id: mongoose.Types.ObjectId;
	createdAt: Date;
	receiptId: string;
	token: string;
}

/** Sort one chunk of receipts into answered / dead tokens / pending (mutates `into`). */
function tallyReceipts(
	ids: string[],
	receipts: Record<string, ExpoPushReceipt>,
	ticketByReceipt: Map<string, TicketRow>,
	into: { answered: string[]; dead: DeadToken[]; stats: ReceiptStats }
): void {
	for (const id of ids) {
		const receipt = receipts[id];
		if (!receipt) {
			into.stats.pending += 1;
			continue;
		}
		into.answered.push(id);
		into.stats.checked += 1;
		if (receipt.status === "ok") {
			continue;
		}
		const ticket = ticketByReceipt.get(id);
		if (receipt.details?.error === "DeviceNotRegistered" && ticket) {
			into.dead.push({ before: ticket.createdAt, token: ticket.token });
			continue;
		}
		into.stats.errors += 1;
		log.warn({
			push: {
				action: "receipt",
				error: receipt.details?.error ?? "unknown",
				message: receipt.message,
			},
		});
	}
}

/** Fetch and tally the receipts of one page of tickets. */
async function checkReceiptPage(
	tickets: TicketRow[],
	pushClient: PushClient,
	stats: ReceiptStats,
	signal: AbortSignal | undefined
): Promise<void> {
	const ticketByReceipt = new Map(tickets.map((t) => [t.receiptId, t]));
	const dead: DeadToken[] = [];
	const answered: string[] = [];
	for (const ids of pushClient.chunkPushNotificationReceiptIds([
		...ticketByReceipt.keys(),
	])) {
		if (signal?.aborted) {
			break;
		}
		let receipts: Record<string, ExpoPushReceipt>;
		try {
			// biome-ignore lint/performance/noAwaitInLoops: sequential on purpose (rate limits, abort between chunks)
			receipts = await pushClient.getPushNotificationReceiptsAsync(ids);
		} catch (error) {
			log.error({
				error: errorMessage(error),
				push: { action: "receipts", chunk: ids.length },
			});
			continue;
		}
		tallyReceipts(ids, receipts, ticketByReceipt, { answered, dead, stats });
	}
	if (answered.length > 0) {
		await PushTicketModel.deleteMany({ receiptId: { $in: answered } });
	}
	stats.pruned += await pruneTokens(dead);
}

/**
 * Check stored tickets' receipts: prune `DeviceNotRegistered` tokens and drop
 * every ticket Expo answered for. Pages through every due ticket (oldest
 * first, keyset cursor) until done or aborted, so a backlog larger than one
 * page is not left to expire unchecked. Tickets unanswered after
 * RECEIPT_GIVE_UP_MS are dropped (Expo keeps receipts about a day).
 */
export async function checkReceipts(
	{
		now = new Date(),
		pageSize = RECEIPT_PAGE,
		signal,
	}: { now?: Date; pageSize?: number; signal?: AbortSignal } = {},
	pushClient: PushClient = getPushClient()
): Promise<ReceiptStats> {
	const stats: ReceiptStats = {
		checked: 0,
		errors: 0,
		expired: 0,
		pending: 0,
		pruned: 0,
	};
	const due = new Date(now.getTime() - RECEIPT_DELAY_MS);
	let cursor: { createdAt: Date; id: mongoose.Types.ObjectId } | null = null;
	while (!signal?.aborted) {
		const after: Record<string, unknown> = cursor
			? {
					$or: [
						{ createdAt: { $gt: cursor.createdAt } },
						{ _id: { $gt: cursor.id }, createdAt: cursor.createdAt },
					],
				}
			: {};
		// biome-ignore lint/performance/noAwaitInLoops: keyset pages, one after another
		const tickets: TicketRow[] = await PushTicketModel.find({
			createdAt: { $lte: due },
			...after,
		})
			.sort({ createdAt: 1, _id: 1 })
			.limit(pageSize)
			.select({ createdAt: 1, receiptId: 1, token: 1 })
			.lean<TicketRow[]>();
		const last = tickets.at(-1);
		if (!last) {
			break;
		}
		cursor = { createdAt: last.createdAt, id: last._id };
		await checkReceiptPage(tickets, pushClient, stats, signal);
		if (tickets.length < pageSize) {
			break;
		}
	}
	const expired = await PushTicketModel.deleteMany({
		createdAt: { $lt: new Date(now.getTime() - RECEIPT_GIVE_UP_MS) },
	});
	stats.expired = expired.deletedCount;
	return stats;
}
