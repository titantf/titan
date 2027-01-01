// Flair: profile cosmetics a player owns and wears on the site. The catalogue
// is code (`@hype/contracts/flair-catalog`); what a player wears is stored on
// the Profile (`flair`), what a player owns is answered by ./ownership.ts.
//
// Equip rules: one item per kind or none; only a known item of that kind; only
// an item the player owns (checked on every equip, never trusted from the
// client). Taking an item off needs no ownership.
//
// A profile theme (#1616) goes on over the player's effect and leaves it
// stored, so taking the theme off brings it back. An effect worn after the
// theme shows on top (`flair.themeOver` names its kind); wearFlair in the
// catalogue is the same rule for the clients. The other pieces of a theme's set
// are items in their own slots (#1850): equipFlairSet wears a set in one go.
//
// A Titan+ member's own theme (#1783) goes in the same slot and covers every
// kind its design dresses, but not through equipFlair:
// ./own-theme/designs.ts puts it on. Taking it off is the same.
// So does a nameplate, avatar frame or name style of their own (#1630), put on
// by ./pieces/pieces.ts. One accepted in the Workshop is an item: it is in no
// catalogue, so getMyFlair adds the ones the player holds.
//
// Season items are campaign contract rewards (#1628) and birthday hats
// (./birthday.ts) are given on the birthday: opening your flair or equipping
// never gives either. Titan's own birthday hat (./titan-birthday.ts) is given
// when the player opens their flair in Titan's birthday week. Medals
// (./legacy.ts) come from the Titan 2 roster. Earned items (./earn.ts: battle pass, achievements,
// contracts) are given when the player opens their flair, or equips the item,
// once the goal is met. Shop items are bought (./buy.ts). Both entry points
// take `now` so tests can set the date.
import type { FlairItemDto, FlairMine } from "@hype/contracts/flair";
import {
	FLAIR,
	type FlairItem,
	type FlairKind,
	type FlairLoadout,
	type FlairSeason,
	findFlairItem,
	flairPriceCents,
	flairSet,
	isThemeCover,
} from "@hype/contracts/flair-catalog";
import { listFlair } from "@hype/contracts/flair-listing";
import { isOwnPieceId } from "@hype/contracts/flair-piece-id";
import { flairBlurb } from "@hype/contracts/flair-words";
import { type mongoose, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { syncAvatarLook } from "../core/avatar-look";
import { heldMadeFlair } from "../inventory/site-items";
import {
	FLAIR_PROFILE_FIELDS,
	grantEarnedFlair,
	grantEarnedItem,
	type ProfileNumbers,
} from "./earn";
import { flairNotFound, flairNotOwned, flairWrongKind } from "./errors";
import { heldLegacyBadges } from "./legacy";
import { holdFlair, ownedFlairIds, ownsFlair } from "./ownership";
import { covered, type WearUpdate, writeWorn } from "./put-on";
import { type FlairRow, UNUSUAL_PROFILE_FIELD, wornLook } from "./ref";
import { takeOffUpdate } from "./take-off";
import { giveTitanHatNow } from "./titan-birthday";

type Session = mongoose.ClientSession;

const seasonDto = ({ from, id, label, until }: FlairSeason) => ({
	from,
	id,
	label,
	until,
});

export const toFlairItemDto = (item: FlairItem): FlairItemDto => ({
	animated: item.animated,
	birthday: item.birthday ?? null,
	blurb: flairBlurb(item),
	id: item.id,
	kind: item.kind,
	name: item.name,
	priceCents: flairPriceCents(item),
	quality: item.quality,
	season: item.season ? seasonDto(item.season) : null,
	source: item.source,
});

/**
 * What the player wears now (cleaned; `{}` when nothing), with the Unusual
 * effect of their Wardrobe: the page draws their avatar from this answer.
 */
export async function equippedFlair(
	steamId: string,
	now: Date = new Date()
): Promise<FlairLoadout> {
	const profile = await ProfileModel.findOne(
		{ steamId },
		{ flair: 1, plusUntil: 1, [UNUSUAL_PROFILE_FIELD]: 1 }
	).lean<FlairRow>();
	return wornLook(profile, now);
}

/**
 * `GET /api/flair/mine`: the catalogue, owned ids (catalogue order), equipped
 * ids, the credit balance and the player's progress toward earned items.
 * `items` is the catalogue as the player may see it (listFlair). Earned items
 * whose goal is met, and in Titan's birthday week that year's Titan hat, are
 * given first; nothing else is given here. Looks from the Workshop the player
 * holds come after the catalogue, under the names of their items.
 */
export async function getMyFlair(
	steamId: string,
	now: Date = new Date()
): Promise<FlairMine> {
	// One read of the profile serves credits, what is worn and the goals.
	const [before, profile] = await Promise.all([
		ownedFlairIds(steamId),
		ProfileModel.findOne(
			{ steamId },
			{
				...FLAIR_PROFILE_FIELDS,
				credits: 1,
				flair: 1,
				plusUntil: 1,
				[UNUSUAL_PROFILE_FIELD]: 1,
			}
		).lean<ProfileNumbers & FlairRow & { credits?: number }>(),
	]);
	const [{ given, progress }, titanHat] = await Promise.all([
		grantEarnedFlair(steamId, before.ids, now, profile),
		giveTitanHatNow(steamId, before.ids, now),
	]);
	const owned = new Set([...before.ids, ...given, ...titanHat]);
	const made = await heldMadeFlair(owned);
	return {
		badgeYear: before.badge?.year ?? null,
		credits: profile?.credits ?? 0,
		equipped: wornLook(profile, now),
		// One listing rule with the web (@hype/contracts/flair-listing): next
		// year's birthday hat stays hidden until it can be given, and a season
		// item the player does not own shows only while its season runs.
		items: [...listFlair(FLAIR, { now: now.getTime(), owned }), ...made].map(
			toFlairItemDto
		),
		kept: before.kept,
		owned: [...FLAIR.filter((i) => owned.has(i.id)), ...made].map((i) => i.id),
		progress,
	};
}

/**
 * The write that wears an owned item. A medal also stores the year from the
 * roster next to it (`flair.badgeYear`, none for Titan 1), so every player
 * reference reads it with the profile it already loads.
 */
async function wearUpdate(
	steamId: string,
	item: FlairItem
): Promise<WearUpdate> {
	if (item.kind === "theme") {
		return {
			$set: { "flair.theme": item.id },
			$unset: { "flair.own": 1, "flair.themeOver": 1 },
		};
	}
	if (item.kind === "siteTheme") {
		return {
			$set: { "flair.siteTheme": item.id },
			$unset: { "flair.siteOwn": 1 },
		};
	}
	if (item.kind !== "badge") {
		return { $set: { [`flair.${item.kind}`]: item.id } };
	}
	// A Titan 1 veteran may also wear the Titan 2 Legacy medal, yearless (#1331).
	const held = (await heldLegacyBadges(steamId)).find(
		(badge) => badge.id === item.id
	);
	if (!held) {
		throw flairNotOwned();
	}
	return held.year === null
		? { $set: { "flair.badge": item.id }, $unset: { "flair.badgeYear": 1 } }
		: { $set: { "flair.badge": item.id, "flair.badgeYear": held.year } };
}

/** Take one kind off. Under a theme, that brings the theme's own piece back. */
async function takeOff(
	steamId: string,
	kind: FlairKind,
	now: Date,
	session?: Session
): Promise<void> {
	if (isThemeCover(kind)) {
		const { matchedCount } = await ProfileModel.updateOne(
			covered(steamId, kind, now),
			{ $pull: { "flair.themeOver": kind } },
			{ session }
		);
		if (matchedCount > 0) {
			return;
		}
	}
	await ProfileModel.updateOne({ steamId }, takeOffUpdate([kind]), {
		session,
	});
}

/**
 * Wear an owned item; a single piece goes on top of a worn theme. Refused when
 * the player's last copy was sold since `assertOwned`.
 */
async function putOn(
	steamId: string,
	item: FlairItem,
	now: Date,
	session: Session
): Promise<void> {
	if (!(await holdFlair(steamId, item.id, session))) {
		throw flairNotOwned();
	}
	const update = await wearUpdate(steamId, item);
	await writeWorn(steamId, item.kind, update, { now, session });
}

/**
 * Owned now. An earned item whose goal was met since the last visit is given
 * on the way; anything else the player does not have is refused, and so is a
 * design of a player's own.
 */
async function assertOwned(
	steamId: string,
	item: FlairItem,
	now: Date
): Promise<void> {
	if (
		isOwnPieceId(item.id) ||
		!(
			(await ownsFlair(steamId, item.id)) ||
			(await grantEarnedItem(steamId, item, now))
		)
	) {
		throw flairNotOwned();
	}
}

/** What is worn after a change; a new backdrop shows in the avatar too (#1833). */
async function changed(
	steamId: string,
	kinds: readonly FlairKind[],
	now: Date
): Promise<{ equipped: FlairLoadout }> {
	if (kinds.includes("backdrop") || kinds.includes("theme")) {
		await syncAvatarLook(steamId, now);
	}
	return { equipped: await equippedFlair(steamId, now) };
}

/**
 * Wear `itemId` in `kind`, or with null take that kind off. Unknown item:
 * 404 FLAIR_NOT_FOUND. Item of another kind: 400 FLAIR_WRONG_KIND. Not owned
 * (and, for an earned item, goal not met) or a design of a player's own (it is
 * worn through ./pieces/pieces.ts): 403 FLAIR_NOT_OWNED. Nothing is written on
 * any refusal.
 */
export async function equipFlair(
	steamId: string,
	kind: FlairKind,
	itemId: string | null,
	now: Date = new Date()
): Promise<{ equipped: FlairLoadout }> {
	if (itemId === null) {
		await takeOff(steamId, kind, now);
		return await changed(steamId, [kind], now);
	}
	const item = findFlairItem(itemId);
	if (!item) {
		throw flairNotFound(itemId);
	}
	if (item.kind !== kind) {
		throw flairWrongKind();
	}
	await assertOwned(steamId, item, now);
	await withTransaction((session) => putOn(steamId, item, now, session));
	return await changed(steamId, [kind], now);
}

/**
 * Wear a whole set at once, or take off what is worn of it (#1850). The same
 * refusals as equipFlair, for every item before anything is written: the
 * player wears all of it or nothing changes. Two items of one kind: 400
 * FLAIR_WRONG_KIND. Off leaves what the player wears instead of a piece.
 */
export async function equipFlairSet(
	steamId: string,
	itemIds: readonly string[],
	on: boolean,
	now: Date = new Date()
): Promise<{ equipped: FlairLoadout }> {
	const unknown = itemIds.find((id) => !findFlairItem(id));
	if (unknown !== undefined) {
		throw flairNotFound(unknown);
	}
	const items = flairSet(itemIds);
	if (new Set(items.map(({ kind }) => kind)).size < items.length) {
		throw flairWrongKind();
	}
	if (on) {
		await Promise.all(items.map((item) => assertOwned(steamId, item, now)));
	}
	const worn = on ? {} : await equippedFlair(steamId, now);
	await withTransaction(async (session) => {
		// One write at a time, the theme first: a piece goes on over it.
		for (const item of items) {
			if (on) {
				// biome-ignore lint/performance/noAwaitInLoops: one transaction
				await putOn(steamId, item, now, session);
			} else if (worn[item.kind] === item.id) {
				await takeOff(steamId, item.kind, now, session);
			}
		}
	});
	return await changed(
		steamId,
		items.map(({ kind }) => kind),
		now
	);
}
