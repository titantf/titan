// What a claim pays and how it is paid. Called only from ./open.ts, inside
// the transaction that inserts the claim row: credits, gems and lucky coins
// through the wallet (one ledger row per currency, referring to the claim),
// items through the inventory's `grantItems`, flair as a `FlairUnlock` row,
// Titan Plus months on the profile's `plusUntil` (with a notification).
import { ADVENT_CONSOLATION_CENTS } from "@hype/contracts/advent-rules";
import {
	FlairUnlockModel,
	type mongoose,
	PLUS_MONTH_MS,
	StoreItemModel,
} from "@hype/db";
import { applyDeltas, type Currency } from "@hype/db/lib/wallet";

import { logEvent } from "../../lib/request-log";
import { extendPlus, notifyPlusGift } from "../commerce/plus";
import { grantItems } from "../inventory/items";
import { type PartLike, payable } from "./rules";
import type { AdventViewerRef } from "./state";

type ClientSession = mongoose.ClientSession;

const CURRENCIES = new Set(["credits", "gems", "luckycoins"]);

/** `parts` with `cents` more credits (a new list; the input is not changed). */
function plusCredits(parts: readonly PartLike[], cents: number): PartLike[] {
	let added = false;
	const out = parts.map((part) => {
		if (part.kind !== "credits" || added) {
			return part;
		}
		added = true;
		return { ...part, amount: (part.amount ?? 0) + cents };
	});
	if (!added) {
		out.push({ amount: cents, kind: "credits" });
	}
	return out;
}

/**
 * What a reward pays this player: the 5 hour rule, then any item whose
 * definition has since been deleted from the catalogue is replaced by the
 * consolation credits (a door never grants a row that points at nothing).
 */
export async function settle(
	reward: PartLike[],
	totalSeconds: number,
	door: { day: number; year: number }
): Promise<{ paid: PartLike[]; reduced: boolean }> {
	const { paid, reduced } = payable(reward, totalSeconds);
	const itemIds = paid
		.filter((p) => p.kind === "item")
		.map((p) => String(p.itemId));
	if (itemIds.length === 0) {
		return { paid, reduced };
	}
	const rows = await StoreItemModel.find(
		{ _id: { $in: itemIds } },
		{ _id: 1 }
	).lean();
	const found = new Set(rows.map((r) => String(r._id)));
	const kept = paid.filter(
		(p) => p.kind !== "item" || found.has(String(p.itemId))
	);
	if (kept.length === paid.length) {
		return { paid, reduced };
	}
	logEvent("warn", {
		action: "advent.item_missing",
		day: door.day,
		missing: itemIds.filter((id) => !found.has(id)),
		year: door.year,
	});
	return { paid: plusCredits(kept, ADVENT_CONSOLATION_CENTS), reduced };
}

/** A door's Titan Plus: extend the membership and tell the player. */
async function payPlus(
	userId: string,
	months: number,
	day: number,
	session: ClientSession
): Promise<void> {
	if (months <= 0) {
		return;
	}
	const until = await extendPlus(userId, months * PLUS_MONTH_MS, session);
	const span = months === 1 ? "1 month" : `${months} months`;
	await notifyPlusGift(
		userId,
		until,
		`Door ${day} of the advent calendar gave you ${span} of Titan+.`,
		session
	);
}

/** Pay the parts of one claim inside its transaction. */
export async function payParts(
	owner: AdventViewerRef,
	parts: readonly PartLike[],
	claim: {
		day: number;
		id: mongoose.Types.ObjectId;
		reason: string;
		year: number;
	},
	session: ClientSession
): Promise<void> {
	const deltas: Partial<Record<Currency, number>> = {};
	for (const part of parts) {
		if (CURRENCIES.has(part.kind)) {
			const currency = part.kind as Currency;
			deltas[currency] = (deltas[currency] ?? 0) + (part.amount ?? 0);
		}
	}
	if (Object.keys(deltas).length > 0) {
		await applyDeltas(owner.userId, deltas, {
			meta: { day: claim.day, year: claim.year },
			reason: claim.reason,
			ref: { id: claim.id, type: "AdventClaim" },
			session,
		});
	}
	for (const part of parts) {
		if (part.kind === "item" && part.itemId) {
			// biome-ignore lint/performance/noAwaitInLoops: a door holds at most 4 parts, written in order in one transaction
			await grantItems(owner, part.itemId, part.quantity ?? 1, session, {
				cause: {
					activity: "advent",
					origin: "event",
					ref: { id: claim.id, type: "AdventClaim" },
				},
			});
		} else if (part.kind === "flair" && part.flairId) {
			// Owned already (bought, or another door): the unique row stays as is.
			await FlairUnlockModel.updateOne(
				{ itemId: part.flairId, steamId: owner.steamId },
				{
					$setOnInsert: {
						itemId: part.flairId,
						source: "advent",
						steamId: owner.steamId,
					},
				},
				{ session, upsert: true }
			);
		} else if (part.kind === "plus") {
			await payPlus(owner.userId, part.amount ?? 0, claim.day, session);
		}
	}
}
