// Test-only event types for the foundation suites (never imported by the app).
// They live outside the contract package so production never accepts them.
import {
	InventoryItemModel,
	NotificationModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { credit, debit } from "@hype/db/lib/wallet";
import { defineEvent } from "@hype/game-contract";
import { MongoServerError } from "mongodb";
import { z } from "zod";

import { InventoryError } from "../../inventory/errors";
import { grantItems } from "../../inventory/items";
import { registerEvent } from "../core/registry";

export const testGrant = defineEvent({
	class: "value",
	description: "TEST: grant credits through the reward kernel.",
	domain: "foundation",
	emitters: ["tests"],
	payload: z.object({ cents: z.number().int().min(1).max(1_000_000) }),
	result: z.object({ balance: z.number().int() }),
	type: "debug.testGrant",
});

export const testImmediate = defineEvent({
	class: "value",
	description: "TEST: immediate type (60 s deadline) that grants credits.",
	domain: "foundation",
	emitters: ["tests"],
	immediate: true,
	payload: z.object({ cents: z.number().int().min(1) }),
	result: z.object({ balance: z.number().int() }),
	type: "debug.testImmediate",
});

export const testDestroy = defineEvent({
	class: "value",
	description: "TEST: counts destroyed items against the server's budget.",
	domain: "foundation",
	emitters: ["tests"],
	payload: z.object({ items: z.number().int().min(1) }),
	result: z.object({ ok: z.boolean() }),
	type: "debug.testDestroy",
});

export const testLimited = defineEvent({
	class: "progress",
	description: "TEST: at most 2 applied per player and minute.",
	domain: "foundation",
	emitters: ["tests"],
	limits: { perPlayerPerMinute: 2 },
	payload: z.object({ n: z.number().int() }),
	result: z.object({ n: z.number().int() }),
	type: "debug.testLimited",
});

export const testFault = defineEvent({
	class: "value",
	description: "TEST: composes services, then fails in various ways.",
	domain: "foundation",
	emitters: ["tests"],
	payload: z.object({
		mode: z.enum([
			"afterWrites",
			"conflict",
			"insufficient",
			"inventory",
			"ok",
		]),
	}),
	result: z.object({ ok: z.boolean() }),
	type: "debug.testFault",
});

export const testTarget = defineEvent({
	class: "value",
	description: "TEST: names another player who must be on the same server.",
	domain: "foundation",
	emitters: ["tests"],
	payload: z.object({ target: z.string() }),
	referencedPlayers: (p) => [p.target],
	result: z.object({ ok: z.boolean() }),
	type: "debug.testTarget",
});

/**
 * Toggle: `debug.testFault {mode:"afterWrites"}` throws after its writes while
 * true. `conflicts` counts the attempts of `{mode:"conflict"}`, which loses a
 * WriteConflict on every attempt (a hot document under load).
 */
export const faults: { conflicts: number; failAfterWrites: boolean } = {
	conflicts: 0,
	failAfterWrites: true,
};

let registered = false;

export function registerTestEvents(): void {
	if (registered) {
		return;
	}
	registered = true;
	const grant = async (
		ctx: Parameters<Parameters<typeof registerEvent>[1]>[0],
		cents: number
	) => {
		const { userId } = ctx;
		if (!userId) {
			return ctx.reject("NO_USER");
		}
		await ctx.rewards.grant(userId, [{ cents, kind: "credits" }], {
			reason: "test",
		});
		const profile = await ProfileModel.findOne(
			{ userId },
			{ credits: 1 },
			{ session: ctx.session }
		).lean();
		return { balance: profile?.credits ?? 0 };
	};
	registerEvent(testGrant, (ctx, payload) => grant(ctx, payload.cents));
	registerEvent(testImmediate, (ctx, payload) => grant(ctx, payload.cents));
	registerEvent(testDestroy, (ctx, payload) => {
		ctx.budget("itemsDestroyed", payload.items);
		return Promise.resolve({ ok: true });
	});
	registerEvent(testLimited, (_ctx, payload) =>
		Promise.resolve({ n: payload.n })
	);
	registerEvent(testTarget, () => Promise.resolve({ ok: true }));
	registerEvent(testFault, async (ctx, payload) => {
		const { steamId, userId } = ctx;
		if (!(userId && steamId)) {
			return ctx.reject("NO_USER");
		}
		switch (payload.mode) {
			case "afterWrites": {
				// No `session` passed on purpose: the ambient transaction must catch these.
				await credit(userId, "credits", 500, { reason: "test.fault" });
				const item = await StoreItemModel.findOne({
					name: "Fault Item",
				}).lean();
				if (item) {
					await grantItems({ steamId, userId }, item._id, 1, ctx.session, {
						cause: { origin: "unknown" },
					});
				}
				await NotificationModel.create({
					message: "fault",
					recipientId: userId,
					title: "fault",
					type: "test.fault",
				});
				if (faults.failAfterWrites) {
					throw new Error("injected fault after writes");
				}
				return { ok: true };
			}
			case "conflict":
				faults.conflicts += 1;
				await new Promise((resolve) => setTimeout(resolve, 50));
				throw new MongoServerError({
					code: 112,
					codeName: "WriteConflict",
					errorLabels: ["TransientTransactionError"],
					errmsg: "WriteConflict (injected)",
				});
			case "insufficient":
				await debit(userId, "credits", 10_000_000, { reason: "test.fault" });
				return { ok: true };
			case "inventory":
				throw new InventoryError(409, "FAVOURITE", "Item is a favourite");
			default:
				return { ok: (await InventoryItemModel.countDocuments({})) >= 0 };
		}
	});
}
