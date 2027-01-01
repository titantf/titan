// What the site search finds by name in the game: items, weapons, pets, maps,
// missions, campaigns, battle passes, chat commands and titles
// (./search-names.ts).
import { plainText } from "@hype/contracts/colour-codes";
import { itemImageUrl } from "@hype/contracts/items";
import { contractWords } from "@hype/contracts/law-words";
import { playedMapName } from "@hype/contracts/map-names";
import {
	petDexNumber,
	petPagePath,
	petPicture,
} from "@hype/contracts/pets/picture";
import { EGG_SPECIES } from "@hype/contracts/pets/species";
import { SLENDER_BOSSES } from "@hype/contracts/slender-bosses.generated";
import { ALL_TITLES } from "@hype/contracts/titles-catalog";
import { weaponDexNumber, weaponPagePath } from "@hype/contracts/weapons/dex";
import {
	CampaignModel,
	ChallengeCategoryModel,
	ChallengeSetModel,
	ServerCommandModel,
} from "@hype/db";

import { playableSetIds } from "../challenges/campaign-steps";
import { isLive } from "../challenges/rules";
import { catalogNames } from "../item-catalog";
import { mapCardGroups } from "../maps/list";
import { listedCampaigns } from "../progression/battlepass";
import { missionRecords } from "../stats/mission-records";
import { weaponDexCards } from "../weapondex/cards";
import { dayOf, type NamedRow, registerNameSource } from "./search-names";

/** Several aliases of one command stand in one field. */
const ALIAS_BREAK = /[\s,]+/;

/**
 * Each map once: its current version, found by the name of any version. The
 * most played first: "2fort" is a name of several maps.
 */
async function maps(): Promise<NamedRow[]> {
	const groups = [...(await mapCardGroups(new Date()))].sort(
		(a, b) => b.item.allTimeSeconds - a.item.allTimeSeconds
	);
	return groups.map(({ family, id, item }) => ({
		description: [item.name, item.creators[0]?.name]
			.filter(Boolean)
			.join(" · "),
		href: `/maps/${encodeURIComponent(item.name)}`,
		id,
		image: item.cover?.url,
		keywords: family.map(({ map }) => map.name),
		name: item.title,
	}));
}

/**
 * The campaigns open now, with a step to play (#2000); one behind an event
 * code is not told.
 */
async function campaigns(): Promise<NamedRow[]> {
	const now = new Date();
	const categories = await ChallengeCategoryModel.find({ enabled: true })
		.select({ _id: 1, name: 1 })
		.lean();
	const sets = await ChallengeSetModel.find({
		categoryId: { $in: categories.map((c) => c._id) },
		code: { $in: ["", null] },
		enabled: true,
		// Only new players have it (#2089).
		newPlayersOnly: { $ne: true },
		// A round of a tournament has its own page (#108).
		tournamentId: null,
		unlockAt: { $lte: now },
	})
		.select({ categoryId: 1, enabled: 1, expiresAt: 1, name: 1, unlockAt: 1 })
		.sort({ unlockAt: -1 })
		.lean();
	const names = new Map(categories.map((c) => [String(c._id), c.name]));
	const playable = await playableSetIds(sets.map((set) => set._id));
	return sets
		.filter((set) => isLive(set, now) && playable.has(String(set._id)))
		.map((set) => ({
			description: names.get(String(set.categoryId)),
			href: `/contracts/campaign?set=${String(set._id)}`,
			id: String(set._id),
			name: contractWords(plainText(set.name)),
		}));
}

async function battlePasses(): Promise<NamedRow[]> {
	const passes = await CampaignModel.find(listedCampaigns())
		.select({ banner: 1, name: 1, slug: 1, startsAt: 1 })
		.sort({ startsAt: -1 })
		.lean();
	return passes.map((pass) => ({
		description: dayOf(pass.startsAt),
		href: `/battlepass/${encodeURIComponent(pass.slug)}`,
		id: String(pass._id),
		image: pass.banner,
		name: plainText(pass.name),
	}));
}

async function commands(): Promise<NamedRow[]> {
	const rows = await ServerCommandModel.find()
		.select({ alias: 1, command: 1, description: 1 })
		.sort({ command: 1 })
		.lean();
	return rows.map((row) => ({
		description: row.description || undefined,
		href: `/commands?q=${encodeURIComponent(row.command)}`,
		id: String(row._id),
		keywords: row.alias ? row.alias.split(ALIAS_BREAK) : [],
		name: row.command,
	}));
}

/** The missions with a record page. A name like "Expert" says its map too. */
async function missions(): Promise<NamedRow[]> {
	const rows = [...(await missionRecords()).values()];
	const seen = new Map<string, number>();
	for (const { name } of rows) {
		seen.set(name, (seen.get(name) ?? 0) + 1);
	}
	return rows.map(({ id, map, name }) => {
		const shared = (seen.get(name) ?? 0) > 1;
		return {
			description: `Fastest times on ${playedMapName(map)}`,
			href: `/missions/${encodeURIComponent(id)}`,
			id,
			keywords: shared ? [name, map, id] : [map, id],
			name: shared ? `${playedMapName(map)}: ${name}` : name,
		};
	});
}

registerNameSource({
	cost: 6,
	key: "items",
	limit: 7,
	load: async () =>
		(await catalogNames()).map(({ href, id, image, name, quality, type }) => ({
			description: [quality, type].filter(Boolean).join(" · "),
			href,
			id,
			image: itemImageUrl(image),
			item: { quality, type },
			keywords: [`${quality} ${name}`],
			name,
		})),
	order: 30,
	title: "Items",
});
registerNameSource({
	cost: 6,
	key: "pets",
	load: () =>
		Promise.resolve(
			EGG_SPECIES.map((species) => ({
				description: `Pet ${petDexNumber(species.id)}`,
				href: petPagePath(species),
				id: String(species.id),
				image: itemImageUrl(petPicture(species)),
				name: species.name,
			}))
		),
	order: 29,
	title: "Pets",
});
registerNameSource({
	cost: 6,
	key: "weapons",
	load: async () =>
		(await weaponDexCards()).map((weapon) => ({
			description: `Weapon ${weaponDexNumber(weapon.id)}`,
			href: weaponPagePath(weapon),
			id: String(weapon.id),
			name: weapon.name,
		})),
	order: 28,
	title: "Weapons",
});
registerNameSource({
	cost: 5,
	key: "maps",
	load: maps,
	order: 32,
	title: "Maps",
});
registerNameSource({
	cost: 5,
	key: "campaigns",
	load: campaigns,
	order: 34,
	title: "Campaigns",
});
registerNameSource({
	cost: 4,
	key: "battle-passes",
	load: battlePasses,
	order: 35,
	title: "Battle passes",
});
registerNameSource({
	cost: 6,
	key: "missions",
	load: missions,
	order: 36,
	title: "Missions",
});
registerNameSource({
	cost: 6,
	key: "bosses",
	load: () =>
		Promise.resolve(
			SLENDER_BOSSES.map(({ name, packs }) => ({
				description: `Slender Fortress · ${packs}`,
				href: "/docs/servers/game-modes#slender-fortress",
				id: name,
				name,
			}))
		),
	order: 37,
	title: "Slender bosses",
});
registerNameSource({
	cost: 8,
	key: "commands",
	load: commands,
	order: 80,
	title: "Chat commands",
	// As in the game's chat: "!shop" is the command, not the shop.
	typedAs: /^[!/]\s*\p{L}/u,
});
registerNameSource({
	cost: 7,
	key: "titles",
	load: () =>
		Promise.resolve(
			ALL_TITLES.map(({ how, id, label, period }) => ({
				description: how,
				// The region owners of the week have a page of their own.
				href: `${period === "week" ? "/titles/weekly" : "/titles"}#${id}`,
				id,
				name: label,
			}))
		),
	order: 82,
	title: "Titles",
});
