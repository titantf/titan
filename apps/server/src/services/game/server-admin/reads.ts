// server-admin: server-scoped reads — welcome text, command reference and the
// download/precache list (legacy titan/welcome.sp, titan/command/function.sp,
// titan/precache.sp `SELECT path, type, download, precache FROM file`), plus
// the server sections built from the same data. Every page stays well below
// the plugin's 16 KB read cache so it is served while the API is degraded.
import { cardDesignerApplicationsOpen } from "@hype/contracts/card-designers";
import { filterByWords, searchWords } from "@hype/contracts/search-words";
import {
	GAME_WELCOME_DEFAULT,
	GameContentFileModel,
	GameServerModel,
	GameWelcomeModel,
	ProfileModel,
	ServerCommandModel,
} from "@hype/db";
import {
	type ContentFileType,
	SERVER_COMMANDS_PAGE_SIZE,
	SERVER_CONTENT_PAGE_SIZE,
} from "@hype/game-contract";

import { ENV } from "../../../env.server";
import { getGameVersion } from "../../servers/game";
import { findServerSponsor } from "../../servers/sponsored/lookup";
import { liveTradebotConfig } from "../../tradebot/config";
import { itemOrdersOpen } from "../../tradebot/payout-order";
import type { GameServerCtx } from "../core/types";
import { escapeRegex, revOf } from "./util";

/** Case-insensitive match (legacy MySQL collation). */
const CI = { locale: "en", strength: 2 } as const;
/** Menu info strings are short; descriptions longer than this are cut. */
const COMMAND_DESCRIPTION_MAX = 240;
const LT_RE = /&lt;/g;
const tradebot = liveTradebotConfig(ENV);

const pages = (total: number, size: number) =>
	Math.max(1, Math.ceil(total / size));

/* --------------------------------- welcome --------------------------------- */

export async function welcomeText(gamemode: string) {
	const key = gamemode.trim() || GAME_WELCOME_DEFAULT;
	const row = await GameWelcomeModel.findOne({ gamemode: key })
		.collation(CI)
		.select({ message: 1 })
		.lean();
	return { gamemode: key, text: row?.message ? row.message : null };
}

export async function welcomeSectionBody() {
	const [count, newest, fallback] = await Promise.all([
		GameWelcomeModel.countDocuments(),
		GameWelcomeModel.findOne()
			.sort({ updatedAt: -1 })
			.select({ updatedAt: 1 })
			.lean(),
		welcomeText(GAME_WELCOME_DEFAULT),
	]);
	return {
		rev: revOf(count, newest?.updatedAt),
		text: fallback.text ?? "",
	};
}

/* --------------------------------- commands -------------------------------- */

async function commandsState() {
	const [categories, newest, count] = await Promise.all([
		ServerCommandModel.distinct("category"),
		ServerCommandModel.findOne()
			.sort({ updatedAt: -1 })
			.select({ updatedAt: 1 })
			.lean(),
		ServerCommandModel.countDocuments(),
	]);
	return {
		categories: (categories as string[])
			.filter((c) => c.trim().length > 0)
			.sort((a, b) => a.localeCompare(b)),
		rev: revOf(count, newest?.updatedAt),
	};
}

export async function commandsSectionBody() {
	const state = await commandsState();
	return { categories: state.categories.length, rev: state.rev };
}

const clean = (s: string | null | undefined) =>
	(s ?? "").trim().replace(LT_RE, "<");

/**
 * `!commands <words>` (#1338): every command whose command, alias or
 * description holds all the words, in the order and with the matching of the
 * site's /commands table (GET /api/servers/commands + filterByWords), so the
 * two lists agree.
 */
async function searchServerCommands(q: string, page: number) {
	const [state, rows] = await Promise.all([
		commandsState(),
		ServerCommandModel.find({})
			.sort({ category: 1, command: 1 })
			.select({ alias: 1, command: 1, description: 1 })
			.lean(),
	]);
	const hits = filterByWords(
		rows,
		q,
		(r) => `${r.command} ${r.alias ?? ""} ${r.description ?? ""}`
	);
	const start = (page - 1) * SERVER_COMMANDS_PAGE_SIZE;
	const shown = hits.slice(start, start + SERVER_COMMANDS_PAGE_SIZE);
	return {
		categories: state.categories,
		category: null,
		items: shown.map((r) => ({
			alias: clean(r.alias),
			command: clean(r.command),
			description: clean(r.description).slice(0, COMMAND_DESCRIPTION_MAX),
		})),
		page,
		pages: pages(hits.length, SERVER_COMMANDS_PAGE_SIZE),
		rev: state.rev,
	};
}

/**
 * Category list, one category's commands, or a search. Categories match whole
 * names, commas included, so the menu lists what the site lists (#1338):
 * "Contracts" no longer pulls in "Your contracts (pool)".
 */
export async function serverCommands(input: {
	category?: string;
	page: number;
	q?: string;
}) {
	if (searchWords(input.q).length > 0) {
		return searchServerCommands(input.q ?? "", input.page);
	}
	const state = await commandsState();
	if (!input.category) {
		return {
			categories: state.categories,
			category: null,
			items: [],
			page: 1,
			pages: 1,
			rev: state.rev,
		};
	}
	const filter = {
		category: { $options: "i", $regex: `^${escapeRegex(input.category)}$` },
	};
	const total = await ServerCommandModel.countDocuments(filter);
	const rows = await ServerCommandModel.find(filter)
		.sort({ command: 1, _id: 1 })
		.collation(CI)
		.skip((input.page - 1) * SERVER_COMMANDS_PAGE_SIZE)
		.limit(SERVER_COMMANDS_PAGE_SIZE)
		.select({ alias: 1, command: 1, description: 1 })
		.lean();
	return {
		categories: state.categories,
		category: input.category,
		items: rows.map((r) => ({
			alias: clean(r.alias),
			command: clean(r.command),
			description: clean(r.description).slice(0, COMMAND_DESCRIPTION_MAX),
		})),
		page: input.page,
		pages: pages(total, SERVER_COMMANDS_PAGE_SIZE),
		rev: state.rev,
	};
}

/* --------------------------------- content --------------------------------- */

async function contentState() {
	const [count, newest] = await Promise.all([
		GameContentFileModel.countDocuments({ enabled: true }),
		GameContentFileModel.findOne()
			.sort({ updatedAt: -1 })
			.select({ updatedAt: 1 })
			.lean(),
	]);
	return { count, rev: revOf(count, newest?.updatedAt) };
}

export async function contentSectionBody() {
	const state = await contentState();
	return { files: state.count, rev: state.rev };
}

export async function serverContent(page: number) {
	const state = await contentState();
	const rows = await GameContentFileModel.find({ enabled: true })
		.sort({ path: 1 })
		.skip((page - 1) * SERVER_CONTENT_PAGE_SIZE)
		.limit(SERVER_CONTENT_PAGE_SIZE)
		.select({ download: 1, path: 1, precache: 1, type: 1 })
		.lean();
	return {
		items: rows.map((r) => ({
			download: r.download,
			path: r.path,
			precache: r.precache,
			type: (r.type ?? "generic") as ContentFileType,
		})),
		page,
		pages: pages(state.count, SERVER_CONTENT_PAGE_SIZE),
		rev: state.rev,
	};
}

/* ------------------------------ server sections ---------------------------- */

export async function serverSectionBody(server: GameServerCtx) {
	const doc = await GameServerModel.findById(server._id)
		.select({ countryId: 1 })
		.lean();
	return {
		address: server.address,
		capabilities: [...server.capabilities],
		countryId: doc?.countryId ?? "",
		name: server.name,
		readsAfk: true,
		region: server.region,
		tags: [...server.tags],
		trust: server.trust,
	};
}

export async function versionSectionBody() {
	const {
		releasedAt,
		updatedAt: _updatedAt,
		...version
	} = await getGameVersion();
	return { ...version, releasedAt: releasedAt?.toISOString() ?? "" };
}

/**
 * What is open on the site now, for the chat tips that call for it: positions
 * that take applications, and withdrawals from the gem bank by the same switch
 * as the site's own links to them (routes/core/flags.ts, #1815).
 */
export async function applicationsSectionBody(
	config = tradebot,
	now = new Date()
) {
	return {
		cardDesigner: cardDesignerApplicationsOpen(now),
		withdrawals: await itemOrdersOpen(config, now),
	};
}

/** The active sponsor of this server (legacy matched `startup_order.ip` to the public IP). */
export async function sponsorSectionBody(server: GameServerCtx) {
	// By GameServer id; the old IP match only while the server has no
	// sponsored_servers row (services/servers/sponsored/lookup.ts).
	const sponsor = await findServerSponsor(server);
	if (!sponsor) {
		return { active: false, name: "", steamId: "" };
	}
	const profile = await ProfileModel.findOne({ userId: sponsor.userId })
		.select({ name: 1, steamId: 1 })
		.lean();
	return {
		active: true,
		name: profile?.name ?? "",
		steamId: sponsor.steamId || profile?.steamId || "",
	};
}
