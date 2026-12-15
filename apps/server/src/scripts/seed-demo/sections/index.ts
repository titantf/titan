import type { Seeder } from "../context";
import { seedAdmin } from "./admin";
import { seedCards } from "./cards";
import { seedCasino } from "./casino";
import { seedCatalog } from "./catalog";
import { seedChat } from "./chat";
import { seedChemistry } from "./chemistry";
import { seedEconomy } from "./economy";
import { seedEvents } from "./events";
import { seedFarm } from "./farm";
import { seedForum } from "./forum";
import { seedGame } from "./game";
import { seedGuilds } from "./guilds";
import { seedItemHistory } from "./item-history";
import { seedMarket } from "./market";
import { seedProgression } from "./progression";
import { seedServers } from "./servers";
import { seedSocial } from "./social";
import { seedStats } from "./stats";
import { seedSupport } from "./support";
import { seedTextItems } from "./text-items";
import { seedUpdates } from "./updates";
import { seedUsers } from "./users";
import { seedWorkshop } from "./workshop";

export interface SeedSection {
	name: string;
	run: (s: Seeder) => Promise<void>;
	/** Bump to re-run a section on databases that already have it. */
	version: number;
}

/** In dependency order. */
export const SECTIONS: SeedSection[] = [
	{ name: "users", run: seedUsers, version: 1 },
	{ name: "catalog", run: seedCatalog, version: 2 },
	{ name: "economy", run: seedEconomy, version: 1 },
	// After economy: new on databases that already have the other sections.
	{ name: "text-items", run: seedTextItems, version: 1 },
	{ name: "market", run: seedMarket, version: 1 },
	{ name: "casino", run: seedCasino, version: 1 },
	{ name: "servers", run: seedServers, version: 1 },
	{ name: "game", run: seedGame, version: 1 },
	{ name: "chat", run: seedChat, version: 1 },
	{ name: "forum", run: seedForum, version: 1 },
	{ name: "social", run: seedSocial, version: 1 },
	{ name: "farm", run: seedFarm, version: 1 },
	{ name: "progression", run: seedProgression, version: 1 },
	{ name: "events", run: seedEvents, version: 1 },
	{ name: "workshop", run: seedWorkshop, version: 1 },
	{ name: "support", run: seedSupport, version: 1 },
	{ name: "admin", run: seedAdmin, version: 1 },
	{ name: "stats", run: seedStats, version: 1 },
	{ name: "guilds", run: seedGuilds, version: 1 },
	// Last, so the earlier sections (market listings, trades) see the same
	// inventories as before cards existed.
	{ name: "cards", run: seedCards, version: 1 },
	// After cards: Pyrolysis (u06) runs Chemistry Sets on top of the rest.
	{ name: "chemistry", run: seedChemistry, version: 1 },
	// After everything that moves items: backfills the copies seeded so far,
	// then writes one item's full story and a few drops through the API.
	{ name: "item-history", run: seedItemHistory, version: 1 },
	// After social and events: the hub's rows of the seeded blog posts, patch
	// notes, events and calendar posts.
	{ name: "updates", run: seedUpdates, version: 1 },
];
