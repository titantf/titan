// What is new for one player, in every section at once (#1559), and the one
// record of what they saw (the SectionSeen model).
import {
	NEWS_LIMITS,
	NEWS_SECTIONS,
	type News,
	type NewsSection,
	type SectionNews,
} from "@hype/contracts/whats-new";
import { mongoose, PlayerQuestModel, SectionSeenModel } from "@hype/db";

import {
	loadActive,
	ownerFilter,
	QUEST_STATUS,
	visible,
} from "../game/quests-law/quest-rows";
import {
	type NewList,
	newCampaigns,
	newInShop,
	newInSupplyStore,
	newOnContractMarket,
	oldestNews,
} from "./lists";

/** Nothing from before the counters existed counts as new. */
export const NEWS_START = new Date("2026-12-23T00:00:00.000Z");

export interface NewsPlayer {
	/** When the account was made: a new player starts at zero. */
	createdAt?: Date | string | null;
	id: string;
	steamId?: string | null;
}

interface SeenRow {
	off?: string[];
	seen?: Record<string, Date>;
}

const userObjectId = (userId: string) => new mongoose.Types.ObjectId(userId);

const isSection = (id: string): id is NewsSection =>
	(NEWS_SECTIONS as readonly string[]).includes(id);

async function newDailies(player: NewsPlayer, since: Date): Promise<NewList> {
	const asOf = new Date();
	if (!player.steamId) {
		return { asOf, items: [] };
	}
	const owner = { steamId: player.steamId, userId: userObjectId(player.id) };
	const any = await PlayerQuestModel.exists({
		...ownerFilter(owner),
		receivedAt: { $gt: since },
		status: QUEST_STATUS.active,
	});
	if (!any) {
		return { asOf, items: [] };
	}
	return {
		asOf,
		items: visible(await loadActive(owner)).flatMap(({ pq }) =>
			pq.receivedAt ? [{ at: pq.receivedAt, id: String(pq._id) }] : []
		),
	};
}

const LISTS: Record<
	NewsSection,
	(player: NewsPlayer, since: Date) => Promise<NewList>
> = {
	campaign: newCampaigns,
	"contract-market": newOnContractMarket,
	daily: newDailies,
	shop: newInShop,
	supply: newInSupplyStore,
};

/**
 * The part of a list that is new to this player, newest first. Something
 * dated after the list was read waits for a later one: "seen" is sent back
 * with that time, so it would stay new for ever.
 */
export function newSince(
	{ asOf, items }: NewList,
	since: Date,
	userId: string
): string[] {
	return items
		.filter((item) => item.at > since && item.at <= asOf && item.by !== userId)
		.sort((a, b) => b.at.getTime() - a.at.getTime())
		.map((item) => item.id);
}

const latest = (dates: Date[]) =>
	new Date(Math.max(...dates.map((date) => date.getTime())));

export async function readNews(
	player: NewsPlayer,
	now = new Date()
): Promise<News> {
	const row = await SectionSeenModel.findOne(
		{ userId: userObjectId(player.id) },
		{ off: 1, seen: 1 }
	).lean<SeenRow | null>();
	const off = (row?.off ?? []).filter(isSection);
	const start = [NEWS_START, oldestNews(now)];
	if (player.createdAt) {
		start.push(new Date(player.createdAt));
	}
	const sections = await Promise.all(
		NEWS_SECTIONS.filter((id) => !off.includes(id)).map(
			async (id): Promise<SectionNews> => {
				const seen = row?.seen?.[id];
				const since = latest(seen ? [...start, seen] : start);
				const list = await LISTS[id](player, since);
				const ids = newSince(list, since, player.id);
				return {
					at: list.asOf.toISOString(),
					claim: false,
					count: ids.length,
					id,
					ids: ids.slice(0, NEWS_LIMITS.ids),
				};
			}
		)
	);
	return {
		off,
		sections: sections.filter((section) => section.claim || section.count > 0),
	};
}

/**
 * The player saw `section` as it was at `at`. Never moves back (two devices
 * can answer out of order) and never past now.
 */
export async function markSeen(
	userId: string,
	section: NewsSection,
	at: Date,
	now = new Date()
): Promise<void> {
	await SectionSeenModel.updateOne(
		{ userId: userObjectId(userId) },
		{
			$max: { [`seen.${section}`]: at < now ? at : now },
			$set: { updatedAt: now },
		},
		{ upsert: true }
	);
}

/** Turns a section's counter on or off, on every device. */
export async function showSection(
	userId: string,
	section: NewsSection,
	shown: boolean,
	now = new Date()
): Promise<void> {
	await SectionSeenModel.updateOne(
		{ userId: userObjectId(userId) },
		{
			...(shown
				? { $pull: { off: section } }
				: { $addToSet: { off: section } }),
			$set: { updatedAt: now },
		},
		{ upsert: true }
	);
}
