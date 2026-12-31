// What the owner and co-admins of a sponsored server see and change on it from
// the site (titantf/titan#672): its template, a short list of settings and the
// co-admins. Every routine takes the caller's rights from ./access, so it only
// ever touches that one server. Start and stop: ./machine.
import {
	type MySponsoredServers,
	SPONSORED_SETTINGS,
	type SponsoredPerson,
	type SponsoredServerPanel,
	type SponsoredSettingValue,
	sponsoredSetting,
	sponsoredSettingProblem,
} from "@hype/contracts/sponsored-server-panel";
import {
	type ConfigSetting,
	serverKey,
} from "@hype/contracts/staff-server-configs";
import { SPONSORED_CO_ADMINS_MAX } from "@hype/contracts/staff-sponsored-servers";
import { ServerTemplateModel, SponsoredServerModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { badRequest, HttpError, notFound } from "../../../lib/errors";
import { loadProfileCards, type ProfileCard } from "../../core/user-cards";
import { configFor, saveConfig } from "../configs";
import { getConfig } from "../configs/shared";
import { staffPlace } from "../format";
import { isLive } from "../live-state/state";
import { loadLive } from "../live-state/store";
import { type TemplateDoc, templateOfServer } from "../templates/lookup";
import {
	listSponsorTemplates,
	moveToSponsorTemplate,
} from "../templates/sponsor";
import {
	type SponsorCaller,
	type SponsoredAccess,
	sponsoredServersOf,
} from "./access";
import { type SponsorLog, sponsorChanges } from "./changes";

export const SPONSOR_NO_TEMPLATE = {
	code: "SPONSOR_NO_TEMPLATE",
	description: "The server is on no template, so it would not read settings",
	status: 409,
};

const idOf = ({ server }: SponsoredAccess) => String(server._id);

/** Every sponsored server the caller owns or runs with its owner. */
export async function mySponsoredServers(
	caller: SponsorCaller
): Promise<MySponsoredServers> {
	const mine = await sponsoredServersOf(caller);
	if (mine.length === 0) {
		return { items: [] };
	}
	const serverIds = mine.map(({ server }) => server._id);
	const [live, templates] = await Promise.all([
		loadLive(serverIds),
		ServerTemplateModel.find({ serverIds: { $in: serverIds } })
			.select("name serverIds")
			.lean<Pick<TemplateDoc, "name" | "serverIds">[]>(),
	]);
	const now = new Date();
	return {
		items: mine.map(({ role, server }) => {
			const id = String(server._id);
			const state = live.get(id);
			return {
				...staffPlace(server, state?.hostname),
				id,
				live:
					state && isLive(state, now)
						? { map: state.map, players: state.players, slots: state.slots }
						: null,
				role,
				templateName:
					templates.find((t) => t.serverIds.some((s) => String(s) === id))
						?.name ?? null,
			};
		}),
	};
}

const personOf = (
	steamId: string,
	card: ProfileCard | undefined
): SponsoredPerson => ({
	avatar: card?.avatar ?? "",
	name: card?.name ?? "",
	steamId,
});

const own = (settings: readonly ConfigSetting[], name: string) =>
	settings.find((s) => s.name.toLowerCase() === name)?.value ?? null;

/** Each setting with the server's own value and what the template gives. */
async function settingValues(
	serverId: string,
	template: TemplateDoc | null,
	saved: readonly ConfigSetting[]
): Promise<SponsoredSettingValue[]> {
	// No map: a game mode or a map with its own rule keeps it, and the panel
	// says so.
	const { settings } = await configFor(serverId, "", template);
	return SPONSORED_SETTINGS.map(({ name }) => {
		const result = settings.find((s) => s.name.toLowerCase() === name);
		return {
			name,
			own: own(saved, name),
			standard:
				(result?.from === "server"
					? result.replaced.at(-1)?.value
					: result?.value) ?? null,
		};
	});
}

export async function sponsoredPanel(
	access: SponsoredAccess
): Promise<SponsoredServerPanel> {
	const id = idOf(access);
	const [template, offered, config, changes, live, owners, coAdmins] =
		await Promise.all([
			templateOfServer(id),
			listSponsorTemplates(),
			getConfig(serverKey(id)),
			sponsorChanges(access),
			loadLive([access.server._id]),
			loadProfileCards([access.ownerId]),
			loadProfileCards(access.coAdminSteamIds, { by: "steamId" }),
		]);
	const owner = owners.get(String(access.ownerId));
	return {
		...staffPlace(access.server, live.get(id)?.hostname),
		changes,
		coAdmins: access.coAdminSteamIds.map((steamId) =>
			personOf(steamId, coAdmins.get(steamId))
		),
		id,
		owner: personOf(access.ownerSteamId || (owner?.steamId ?? ""), owner),
		paidUntil: access.paidUntil?.toISOString() ?? null,
		role: access.role,
		settings: await settingValues(id, template, config.settings),
		settingsRevision: config.revision,
		template: template
			? { id: String(template._id), name: template.name }
			: null,
		templates: offered.items,
	};
}

export async function pickSponsoredTemplate(
	access: SponsoredAccess,
	templateId: string,
	log: SponsorLog
): Promise<void> {
	await moveToSponsorTemplate(
		idOf(access),
		templateId,
		({ from, to }, session) =>
			log(
				from
					? `switched the template from ${from} to ${to}`
					: `put the server on the template ${to}`,
				session
			)
	);
}

const shown = (name: string, value: string | null) => {
	if (value === null) {
		return "standard";
	}
	if (sponsoredSetting(name)?.kind !== "switch") {
		return value;
	}
	return value === "0" ? "off" : "on";
};

/**
 * Set some of the settings a sponsor may change; null goes back to the
 * standard value. Whatever else staff set for this server stays, and the
 * template is not touched.
 */
export async function saveSponsoredSettings(
	access: SponsoredAccess,
	revision: number,
	values: readonly { name: string; value: string | null }[],
	log: SponsorLog
): Promise<void> {
	const wanted = new Map<string, string | null>();
	for (const { name, value } of values) {
		const setting = sponsoredSetting(name);
		const problem = setting
			? value !== null && sponsoredSettingProblem(name, value)
			: `${name} cannot be changed here`;
		if (problem) {
			throw badRequest(problem);
		}
		wanted.set(name.toLowerCase(), value);
	}
	const id = idOf(access);
	if (!(await templateOfServer(id))) {
		throw new HttpError(
			409,
			SPONSOR_NO_TEMPLATE.code,
			"Pick a template first: without one the server does not read these settings."
		);
	}
	const { settings } = await getConfig(serverKey(id));
	const changes = [...wanted]
		.filter(([name, value]) => own(settings, name) !== value)
		.map(
			([name, value]) =>
				`${sponsoredSetting(name)?.label ?? name} from ${shown(name, own(settings, name))} to ${shown(name, value)}`
		);
	if (changes.length === 0) {
		return;
	}
	// An old `revision` is refused in there, also when `settings` are newer.
	await saveConfig(
		serverKey(id),
		revision,
		{
			settings: [
				...settings.filter(({ name }) => !wanted.has(name.toLowerCase())),
				...[...wanted].flatMap(([name, value]) =>
					value === null ? [] : [{ name, value }]
				),
			],
		},
		(_text, session) => log(`changed settings: ${changes.join(", ")}`, session)
	);
}

/** The owner's whole list of co-admins; not for a co-admin to call. */
export async function setSponsoredCoAdmins(
	access: SponsoredAccess,
	steamIds: readonly string[],
	log: SponsorLog
): Promise<void> {
	const wanted = [...new Set(steamIds)];
	if (wanted.length > SPONSORED_CO_ADMINS_MAX) {
		throw badRequest(`You can add up to ${SPONSORED_CO_ADMINS_MAX} co-admins`);
	}
	const cards = await loadProfileCards([...wanted, ...access.coAdminSteamIds], {
		by: "steamId",
	});
	const ownerId = String(access.ownerId);
	for (const steamId of wanted) {
		if (
			steamId === access.ownerSteamId ||
			cards.get(steamId)?.userId === ownerId
		) {
			throw badRequest("This player is the owner already");
		}
		if (!(cards.has(steamId) || access.coAdminSteamIds.includes(steamId))) {
			throw badRequest("This player has no titan.tf profile yet");
		}
	}
	const nameOf = (steamId: string) =>
		`${cards.get(steamId)?.name || "a player"} (${steamId})`;
	await withTransaction(async (session) => {
		// Only while the owner is still the same: the server may have a new one.
		const before = await SponsoredServerModel.findOneAndUpdate(
			{ active: true, gameServerId: access.server._id, userId: access.ownerId },
			{ $set: { coAdminSteamIds: wanted } },
			{ returnDocument: "before", runValidators: true, session }
		)
			.select({ coAdminSteamIds: 1 })
			.lean();
		if (!before) {
			throw notFound("Server not found");
		}
		const had = before.coAdminSteamIds ?? [];
		const added = wanted.filter((steamId) => !had.includes(steamId));
		const removed = had.filter((steamId) => !wanted.includes(steamId));
		const words = [
			added.length > 0 ? `added co-admin ${added.map(nameOf).join(", ")}` : "",
			removed.length > 0
				? `removed co-admin ${removed.map(nameOf).join(", ")}`
				: "",
		].filter(Boolean);
		if (words.length > 0) {
			await log(words.join("; "), session);
		}
	});
}
