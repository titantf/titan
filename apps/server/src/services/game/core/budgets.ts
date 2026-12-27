// Value-flow budgets per server and UTC hour (ARCHITECTURE.md §9.2), also
// bound per rolling 24 h (`BUDGET_DAILY_HOURS` × the hourly limit). A limit
// of 0 forbids the flow entirely (everywhere: `budgetMeter` and the
// `newUsers` check). A breach stops only the event whose own flow would go
// over the limit; every other event, value or not, keeps working, and the
// token is never suspended by a budget (#825: one purchase cut a public
// server off for four hours). A background value-flow event over the limit
// is held (`BUDGET_HELD`) and replayed when there is room (budget-hold.ts,
// #1134); an event a player waits on (casino, store) and `newUsers` are
// rejected (`BUDGET_EXCEEDED`). Alerts and the admin page in plain words:
// budget-alerts.ts. The flow of an applied event is added after commit (best
// effort `$inc`).
import { adminRoleQuery } from "@hype/auth";
import {
	GameAlertModel,
	GameServerBudgetModel,
	GameServerModel,
	NotificationModel,
	UserModel,
} from "@hype/db";
import { BUDGET_DAILY_HOURS, type ServerBudgets } from "@hype/game-contract";

import { forgetServerTokens } from "../../servers/tokens";
import { type BudgetBreach, serverAdminHref, serverLabel } from "./budget-text";
import { GameRejection, isDuplicateKey } from "./errors";
import type { BudgetField, GameServerCtx, ObjectId } from "./types";

export const hourOf = (d: Date) =>
	new Date(Math.floor(d.getTime() / 3_600_000) * 3_600_000);

/** Usage of the current hour, plus the rolling 24 h sum in `daily`. */
export type BudgetUsage = Partial<ServerBudgets> & {
	daily?: Partial<ServerBudgets>;
};

const BUDGET_KEYS = [
	"battlepassXpOut",
	"creditsOutCents",
	"creditsSpentCents",
	"gemsOut",
	"gemsSpent",
	"itemsDestroyed",
	"itemsOut",
	"levelUps",
	"luckycoinsOut",
	"newUsers",
	"p2pTransfersCents",
	"storeSpentCents",
	"tokensOut",
	"xpOut",
] as const satisfies readonly BudgetField[];

const DAY_HOURS = 24;

export async function currentUsage(
	serverId: ObjectId,
	now: Date
): Promise<BudgetUsage> {
	const hour = hourOf(now);
	const docs = await GameServerBudgetModel.find({
		hour: {
			$gt: new Date(hour.getTime() - DAY_HOURS * 3_600_000),
			$lte: hour,
		},
		serverId,
	}).lean<(Partial<ServerBudgets> & { hour: Date })[]>();
	const usage: BudgetUsage = {};
	const daily: Partial<ServerBudgets> = {};
	for (const doc of docs) {
		for (const k of BUDGET_KEYS) {
			const v = doc[k];
			if (typeof v !== "number") {
				continue;
			}
			daily[k] = (daily[k] ?? 0) + v;
			if (doc.hour.getTime() === hour.getTime()) {
				usage[k] = v;
			}
		}
	}
	usage.daily = daily;
	return usage;
}

/** Rolling 24 h limit of a field. */
export const dailyLimit = (server: GameServerCtx, field: BudgetField) =>
	server.budgets[field] * BUDGET_DAILY_HOURS;

/** A system notification to every admin (at most 50), best effort. */
export async function notifyAdmins(note: {
	message: string;
	/** `href`: the staff page the notification opens (same site). */
	payload: Record<string, string> & { href: string };
	title: string;
	type: string;
}): Promise<void> {
	const admins = await UserModel.find({ role: adminRoleQuery() })
		.select("_id")
		.limit(50)
		.lean();
	if (admins.length === 0) {
		return;
	}
	await NotificationModel.insertMany(
		admins.map((a) => ({
			category: "system",
			message: note.message,
			payload: note.payload,
			recipientId: a._id,
			title: note.title,
			type: note.type,
		}))
	).catch(() => undefined);
}

/** Suspend a server token (an admin action) and alert admins. */
export async function suspendServer(
	serverId: ObjectId,
	reason: string,
	now = new Date()
): Promise<boolean> {
	const res = await GameServerModel.updateOne(
		{ _id: serverId, suspendedAt: null },
		{ $set: { suspendReason: reason, suspendedAt: now } }
	);
	if (res.modifiedCount === 0) {
		return false;
	}
	// Read requests may answer from the 5 s token cache: drop this server's
	// entries so a suspension holds on every route at once.
	forgetServerTokens(serverId);
	await GameAlertModel.create({
		data: { reason },
		kind: "suspended",
		message: `Game server token suspended: ${reason}`,
		serverId,
	}).catch(() => undefined);
	const doc = await GameServerModel.findById(serverId)
		.select("address alias")
		.lean<{ address?: string; alias?: string | null }>()
		.catch(() => null);
	const who = serverLabel({
		_id: serverId,
		address: doc?.address ?? "",
		name: doc?.alias ?? "",
	});
	await notifyAdmins({
		message: `${who} was suspended: ${reason}`,
		payload: {
			href: serverAdminHref(serverId),
			reason,
			serverId: String(serverId),
		},
		title: "Game server suspended",
		type: "game.server.suspended",
	});
	return true;
}

/**
 * Lift a suspension and resolve the server's open `suspended` alerts, so the
 * admin list never shows a suspension that is over (#825). Also cleans up a
 * stale alert of a server that is no longer suspended.
 */
export async function unsuspendServer(
	serverId: string,
	now = new Date()
): Promise<boolean> {
	const res = await GameServerModel.updateOne(
		{ _id: serverId },
		{ $set: { suspendReason: "", suspendedAt: null } }
	);
	forgetServerTokens(serverId);
	if (res.matchedCount !== 1) {
		return false;
	}
	await GameAlertModel.updateMany(
		{ kind: "suspended", resolvedAt: null, serverId },
		{ $set: { resolvedAt: now } }
	);
	return true;
}

/**
 * Thrown by `ctx.budget` when a grant would breach an hourly or rolling daily
 * budget. Only this event is stopped: a value flow is held and replayed
 * (event-failure.ts, budget-hold.ts), `newUsers` is rejected. `drain` =
 * false marks one event that is larger than the whole limit on its own (a
 * priced item above the hourly cap). `breach` carries the numbers for the
 * staff alert.
 */
export class BudgetExceeded extends GameRejection {
	readonly field: BudgetField;
	readonly drain: boolean;
	readonly breach: BudgetBreach | null;
	constructor(field: BudgetField, drain = true, breach?: BudgetBreach) {
		super(
			"BUDGET_EXCEEDED",
			drain
				? `Hourly ${field} budget exceeded`
				: `This event alone is larger than the hourly ${field} budget`
		);
		this.field = field;
		this.drain = drain;
		this.breach = breach ?? null;
	}
}

/** Fields whose breach pages the admins and may hold the event (every value flow; not `newUsers`). */
export const isValueFlow = (field: BudgetField) => field !== "newUsers";

/** Would `amount` more of `field` breach the hourly or rolling daily limit? 0 forbids. */
export function wouldBreach(
	server: GameServerCtx,
	usage: BudgetUsage,
	field: BudgetField,
	amount: number
): boolean {
	return (
		(usage[field] ?? 0) + amount > server.budgets[field] ||
		(usage.daily?.[field] ?? 0) + amount > dailyLimit(server, field)
	);
}

/** The window a breaching `amount` breaks (hour first) and its numbers. */
export function breachOf(
	server: GameServerCtx,
	usage: BudgetUsage,
	field: BudgetField,
	amount: number
): BudgetBreach {
	const hourUsed = usage[field] ?? 0;
	if (hourUsed + amount > server.budgets[field]) {
		return {
			eventAmount: amount,
			limit: server.budgets[field],
			used: hourUsed,
			window: "hour",
		};
	}
	return {
		eventAmount: amount,
		limit: dailyLimit(server, field),
		used: usage.daily?.[field] ?? 0,
		window: "day",
	};
}

/**
 * One event whose own flow is above the hourly limit: no usage could make it
 * fit, so it is a price or size problem, not a drain. A limit of 0 forbids
 * the flow, and any use of it stays a drain.
 */
export const isOversize = (
	server: GameServerCtx,
	field: BudgetField,
	eventFlow: number
) => server.budgets[field] > 0 && eventFlow > server.budgets[field];

/**
 * Budget accounting for one event attempt: `add` throws `BudgetExceeded`
 * when usage + this event's flow would exceed a limit (a limit of 0 forbids
 * the flow entirely).
 */
export function budgetMeter(server: GameServerCtx, usage: BudgetUsage) {
	const flow: Partial<Record<BudgetField, number>> = {};
	return {
		add(field: BudgetField, amount: number) {
			if (!(Number.isFinite(amount) && amount > 0)) {
				return;
			}
			const next = (flow[field] ?? 0) + amount;
			if (wouldBreach(server, usage, field, next)) {
				throw new BudgetExceeded(
					field,
					!isOversize(server, field, next),
					breachOf(server, usage, field, next)
				);
			}
			flow[field] = next;
		},
		flow,
	};
}

/**
 * Reserve `amount` of `field` atomically before an effect that is not part of
 * an event transaction (`newUsers`): concurrent player groups of one batch
 * can not overshoot the hourly limit. Throws `BudgetExceeded` (nothing kept)
 * when it does not fit; give it back with `releaseBudget` when the effect
 * does not happen.
 */
export async function reserveBudget(
	server: GameServerCtx,
	field: BudgetField,
	amount: number,
	now: Date
): Promise<void> {
	const usage = await currentUsage(server._id, now);
	if (wouldBreach(server, usage, field, amount)) {
		throw new BudgetExceeded(
			field,
			true,
			breachOf(server, usage, field, amount)
		);
	}
	const filter = { hour: hourOf(now), serverId: server._id };
	const update = { $inc: { [field]: amount } };
	const options = {
		projection: { [field]: 1 },
		returnDocument: "after" as const,
	};
	const doc = await GameServerBudgetModel.findOneAndUpdate(filter, update, {
		...options,
		upsert: true,
	})
		.lean<Partial<ServerBudgets>>()
		.catch(async (error: unknown) => {
			if (!isDuplicateKey(error)) {
				throw error;
			}
			return await GameServerBudgetModel.findOneAndUpdate(
				filter,
				update,
				options
			).lean<Partial<ServerBudgets>>();
		});
	const after = doc?.[field] ?? amount;
	if (after > server.budgets[field]) {
		await releaseBudget(server._id, field, amount, now);
		throw new BudgetExceeded(field, true, {
			eventAmount: amount,
			limit: server.budgets[field],
			used: after - amount,
			window: "hour",
		});
	}
}

/** Give back a `reserveBudget` whose effect did not happen. */
export async function releaseBudget(
	serverId: ObjectId,
	field: BudgetField,
	amount: number,
	now: Date
): Promise<void> {
	await GameServerBudgetModel.updateOne(
		{ hour: hourOf(now), serverId },
		{ $inc: { [field]: -amount } }
	);
}

/**
 * Add an applied event's value flow to the server's hour (after commit).
 * Returns the hour's totals of those fields right after this add, so of two
 * events at the same moment exactly one sees a level crossed (`warnBudget`).
 */
export async function addBudgetUsage(
	serverId: ObjectId,
	flow: Partial<Record<BudgetField, number>>,
	now: Date
): Promise<Partial<ServerBudgets>> {
	const inc: Record<string, number> = {};
	const projection: Record<string, 1> = {};
	for (const [k, v] of Object.entries(flow)) {
		if (typeof v === "number" && v > 0) {
			inc[k] = v;
			projection[k] = 1;
		}
	}
	if (Object.keys(inc).length === 0) {
		return {};
	}
	const filter = { hour: hourOf(now), serverId };
	const update = { $inc: inc };
	const options = { projection, returnDocument: "after" as const };
	const doc = await GameServerBudgetModel.findOneAndUpdate(filter, update, {
		...options,
		upsert: true,
	})
		.lean<Partial<ServerBudgets>>()
		.catch(async (error: unknown) => {
			if (!isDuplicateKey(error)) {
				throw error;
			}
			return await GameServerBudgetModel.findOneAndUpdate(
				filter,
				update,
				options
			).lean<Partial<ServerBudgets>>();
		});
	return doc ?? {};
}
