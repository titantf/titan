// The map theme presets of staff (titantf/titan#1857): an own mix of sky,
// light, colours, fog and weather with a name, made on the website or in game
// (`!themes` > Customize). They are kept here and every game server fetches
// them, so a preset works on all of them. After a change the servers are told
// with `sm_theme presets`; one that is down asks at its next map start.
import {
	SERVER_THEME_LOOKS,
	type ServerThemeLook,
	type ServerThemePreset,
	skyOf,
	THEME_COLORS,
	THEME_PRESETS_MAX,
} from "@hype/contracts/staff-server-theme-looks";
import {
	SERVER_THEMES,
	THEME_AUTO,
	THEME_CUSTOM,
	THEME_NONE,
	THEME_RANDOM,
	themeTitle,
} from "@hype/contracts/staff-server-themes";
import {
	GameServerModel,
	type mongoose,
	RconCommandModel,
	ServerThemePresetModel,
	ServerThemesModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import type { MapThemePresetsResponse } from "@hype/game-contract";

import { HttpError, notFound } from "../../lib/errors";
import { type LogActor, logStaffAction } from "../admin/logs";
import { addConsoleLines } from "./console/store";
import { queueRconCommand } from "./game";

type Id = mongoose.Types.ObjectId;

export const PRESET_TITLE_TAKEN = {
	code: "THEME_PRESET_TITLE_TAKEN",
	description: "Another theme or preset has this name",
	status: 409,
};
export const PRESET_CHANGED = {
	code: "THEME_PRESET_CHANGED",
	description: "Somebody else changed the preset since it was opened",
	status: 409,
};
export const PRESETS_FULL = {
	code: "THEME_PRESETS_FULL",
	description: "There are as many presets as the servers can keep",
	status: 409,
};
export const PRESET_LOOK_UNKNOWN = {
	code: "THEME_LOOK_UNKNOWN",
	description: "A sky or a set of colours that is not in the list",
	status: 400,
};
export const THEME_UNKNOWN = {
	code: "THEME_UNKNOWN",
	description: "No theme and no preset has this name",
	status: 400,
};

const FETCH_COMMAND = "sm_theme presets";

/** The choices that are not a theme with a look of its own. */
const CHOICES: readonly string[] = [THEME_NONE, THEME_RANDOM, THEME_AUTO];

/** Names `sm_theme` or the website reads as something else. */
const RESERVED = new Set([
	...CHOICES,
	...SERVER_THEMES.map((theme) => theme.name),
	THEME_CUSTOM,
	"always",
	"every",
	"info",
	"new",
	"next",
	"now",
	"off",
	"presets",
	"save",
]);
const TAKEN_TITLES = new Set(
	[...CHOICES, THEME_CUSTOM, ...SERVER_THEMES.map((theme) => theme.name)].map(
		(name) => themeTitle(name).toLowerCase()
	)
);

interface PresetRow {
	look: ServerThemeLook;
	name: string;
	rev: number;
	title: string;
	updatedAt: Date;
}

const presetRows = () =>
	ServerThemePresetModel.find()
		.sort({ titleKey: 1 })
		.limit(THEME_PRESETS_MAX)
		.lean<PresetRow[]>();

const presetOf = ({
	look,
	name,
	title,
	updatedAt,
}: PresetRow): ServerThemePreset => ({
	look,
	name,
	title,
	updatedAt: updatedAt.toISOString(),
});

/** Every preset, for the staff pages. */
export async function listThemePresets(): Promise<ServerThemePreset[]> {
	return (await presetRows()).map(presetOf);
}

/** ... and for the game servers. */
export async function gameThemePresets(): Promise<MapThemePresetsResponse> {
	const rows = await presetRows();
	return {
		presets: rows.map(({ look, name, rev, title }) => ({
			look,
			name,
			rev,
			title,
		})),
	};
}

/** The title of a theme, a preset or a choice; refuses a name nobody has. */
export async function themeChoiceTitle(name: string): Promise<string> {
	if (CHOICES.includes(name) || Object.hasOwn(SERVER_THEME_LOOKS, name)) {
		return themeTitle(name);
	}
	const preset = await ServerThemePresetModel.findOne({ name })
		.select("title")
		.lean<{ title: string }>();
	if (!preset) {
		throw new HttpError(
			400,
			THEME_UNKNOWN.code,
			"There is no theme with this name. It may have been deleted."
		);
	}
	return preset.title;
}

function assertLook(look: ServerThemeLook): void {
	if (!(skyOf(look.sky) && THEME_COLORS.some((c) => c.name === look.colors))) {
		throw new HttpError(
			400,
			PRESET_LOOK_UNKNOWN.code,
			"This sky or these colours are not in the list"
		);
	}
}

const titleTaken = (title: string) =>
	new HttpError(
		409,
		PRESET_TITLE_TAKEN.code,
		`There is a theme called ${title} already. Choose another name.`
	);

const NAME_MAX = 15;
const LETTERS = "abcdefghijklmnopqrstuvwxyz";

/** A free name for `sm_theme` from a title: "Quiet woods 2" is `quietwoods`. */
function freeName(title: string, taken: ReadonlySet<string>): string {
	const letters = title
		.normalize("NFD")
		.toLowerCase()
		.replace(/[^a-z]/g, "");
	const base = letters.slice(0, NAME_MAX) || "preset";
	if (!taken.has(base)) {
		return base;
	}
	for (const first of LETTERS) {
		for (const second of LETTERS) {
			const name = `${base.slice(0, NAME_MAX - 2)}${first}${second}`;
			if (!taken.has(name)) {
				return name;
			}
		}
	}
	throw titleTaken(title);
}

/** The servers that run the themes plugin and are switched on, with their map. */
async function themeServers(): Promise<{ map: string; serverId: Id }[]> {
	const [servers, reports] = await Promise.all([
		GameServerModel.find({ enabled: { $ne: false } })
			.select({ _id: 1 })
			.lean<{ _id: Id }[]>(),
		ServerThemesModel.find({ reportedAt: { $ne: null } })
			.select({ map: 1, serverId: 1 })
			.lean<{ map: string; serverId: Id }[]>(),
	]);
	const enabled = new Set(servers.map(({ _id }) => String(_id)));
	return reports.filter(({ serverId }) => enabled.has(String(serverId)));
}

/** Tell the servers to fetch the presets, unless they are about to do it. */
async function announcePresets(actor: LogActor): Promise<void> {
	const [servers, waiting] = await Promise.all([
		themeServers(),
		RconCommandModel.find({ command: FETCH_COMMAND, issued: false })
			.select({ serverId: 1 })
			.lean<{ serverId: Id }[]>(),
	]);
	const told = new Set(waiting.map((row) => String(row.serverId)));
	await Promise.all(
		servers
			.filter(({ serverId }) => !told.has(String(serverId)))
			.map(({ serverId }) =>
				queueRconCommand({
					command: FETCH_COMMAND,
					issuerSteamId: actor.steamId,
					issuerUserId: actor.id,
					serverId,
				})
			)
	);
}

/** Where the change was made: the staff log says so. */
export interface PresetSource {
	/** The game server it was made on; the website when left out. */
	hostname?: string;
}

/** A new preset. A copy is a new one with the same look. */
export async function createThemePreset(
	actor: LogActor,
	{ look, title }: { look: ServerThemeLook; title: string },
	source: PresetSource = {},
	now = new Date()
): Promise<ServerThemePreset> {
	assertLook(look);
	const titleKey = title.toLowerCase();
	const rows = await ServerThemePresetModel.find()
		.select({ name: 1, titleKey: 1 })
		.lean<{ name: string; titleKey: string }[]>();
	if (
		TAKEN_TITLES.has(titleKey) ||
		rows.some((row) => row.titleKey === titleKey)
	) {
		throw titleTaken(title);
	}
	if (rows.length >= THEME_PRESETS_MAX) {
		throw new HttpError(
			409,
			PRESETS_FULL.code,
			`There are ${THEME_PRESETS_MAX} presets already. Delete one first.`
		);
	}
	const taken = new Set([...RESERVED, ...rows.map((row) => row.name)]);
	try {
		const doc = await ServerThemePresetModel.create({
			look,
			name: freeName(title, taken),
			rev: Math.floor(now.getTime() / 1000),
			title,
			titleKey,
		});
		await logStaffAction(actor, `made the map theme preset "${title}"`, source);
		await announcePresets(actor);
		return presetOf(doc.toObject() as unknown as PresetRow);
	} catch (error) {
		// Two admins saved the same name at the same moment.
		throw isDuplicateKeyError(error) ? titleTaken(title) : error;
	}
}

/**
 * Another title or another look for a preset. `seen`: its `updatedAt` when the
 * editor opened it; the save is refused when it changed since.
 */
export async function changeThemePreset(
	actor: LogActor,
	name: string,
	{
		look,
		seen,
		title,
	}: { look?: ServerThemeLook; seen?: string; title?: string },
	source: PresetSource = {}
): Promise<ServerThemePreset> {
	if (look) {
		assertLook(look);
	}
	if (title && TAKEN_TITLES.has(title.toLowerCase())) {
		throw titleTaken(title);
	}
	const before = await ServerThemePresetModel.findOneAndUpdate(
		{ name, ...(seen ? { updatedAt: new Date(seen) } : {}) },
		{
			$inc: { rev: 1 },
			$set: {
				...(look ? { look } : {}),
				...(title ? { title, titleKey: title.toLowerCase() } : {}),
			},
		},
		{ returnDocument: "before" }
	)
		.lean<PresetRow>()
		.catch((error: unknown) => {
			throw title && isDuplicateKeyError(error) ? titleTaken(title) : error;
		});
	if (!before) {
		if (seen && (await ServerThemePresetModel.exists({ name }))) {
			throw new HttpError(
				409,
				PRESET_CHANGED.code,
				"Somebody changed this preset while you had it open. Open it again to see it, then save."
			);
		}
		throw notFound("This preset is gone. Somebody may have deleted it.");
	}
	const did = [
		look ? "changed the look of" : "",
		title && title !== before.title ? "renamed" : "",
	].filter(Boolean);
	const to = title && title !== before.title ? ` to "${title}"` : "";
	await logStaffAction(
		actor,
		`${did.join(" and ") || "saved"} the map theme preset "${before.title}"${to}`,
		source
	);
	await announcePresets(actor);
	const after = await ServerThemePresetModel.findOne({
		name,
	}).lean<PresetRow>();
	return presetOf(after ?? before);
}

/** Delete a preset; a server that has it saved goes back to the usual look. */
export async function deleteThemePreset(
	actor: LogActor,
	name: string,
	source: PresetSource = {}
): Promise<void> {
	const gone = await ServerThemePresetModel.findOneAndDelete({
		name,
	}).lean<PresetRow>();
	if (!gone) {
		throw notFound("This preset is gone already.");
	}
	await logStaffAction(
		actor,
		`deleted the map theme preset "${gone.title}"`,
		source
	);
	await announcePresets(actor);
}

/**
 * Save a theme for every map of every server, or take that back (`auto`).
 * Each server gets it as its own `sm_theme` command. Returns how many.
 */
export async function chooseThemeEverywhere(
	actor: LogActor,
	theme: string,
	source: PresetSource = {},
	now = new Date()
): Promise<number> {
	const title = await themeChoiceTitle(theme);
	const command = `sm_theme ${theme === THEME_NONE ? "off" : theme} every`;
	const servers = await themeServers();
	await Promise.all(
		servers.map(async ({ map, serverId }) => {
			const queued = await queueRconCommand({
				command,
				issuerSteamId: actor.steamId,
				issuerUserId: actor.id,
				serverId,
			});
			await ServerThemesModel.updateOne(
				{ serverId },
				{
					$set: {
						asked: {
							at: now,
							commandId: queued._id,
							map,
							theme,
							where: "every",
						},
					},
				}
			);
			await addConsoleLines(serverId, [
				{ by: actor.name, text: `> ${command}` },
			]);
		})
	);
	await logStaffAction(
		actor,
		theme === THEME_AUTO
			? `took back the theme for every map of every server (${servers.length})`
			: `chose the theme "${title}" for every map of every server (${servers.length})`,
		source
	);
	return servers.length;
}
