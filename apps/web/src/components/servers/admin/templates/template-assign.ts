// Which servers load a template: the one save behind the template's Servers
// tab and "Change template" on a server's page. What a change means for the
// server is worked out here too. Pure, with a test.
import type { MissionPoolSummary } from "@hype/contracts/staff-mission-pools";
import type {
	ServerTemplate,
	ServerTemplateList,
	ServerTemplateSummary,
} from "@hype/contracts/staff-server-templates";

import { countLabel } from "@/lib/format";

/** The names in a row before "and 3 more". */
const NAMES_SHOWN = 6;

/** The whole server list to save on one template. */
export interface ServerAssignment {
	serverIds: string[];
	templateId: string;
	/** The servers it has now; the save is refused when that changed. */
	was: string[];
}

/**
 * What to save so that the server loads `next` (null: no template). A save
 * holds every server of a template, so the others on it are kept. Null when
 * the server is on `next` already or is gone.
 */
export function assignmentFor(
	list: Pick<ServerTemplateList, "servers">,
	serverId: string,
	next: string | null
): ServerAssignment | null {
	const now = list.servers.find((server) => server.id === serverId);
	if (!now || now.templateId === next) {
		return null;
	}
	const templateId = next ?? now.templateId;
	if (!templateId) {
		return null;
	}
	const was = list.servers
		.filter((s) => s.templateId === templateId)
		.map((s) => s.id);
	const rest = was.filter((id) => id !== serverId);
	return { serverIds: next ? [...rest, serverId] : rest, templateId, was };
}

/** "Pool: MvM rotation · Game modes: MvM, VSH · 12 plugins". */
export function templateContentLine(
	template: ServerTemplateSummary,
	data: Pick<ServerTemplateList, "packs" | "pools">
): string {
	const pool = data.pools.find((p) => p.id === template.poolId);
	const packs = namesOf(template.packIds, data.packs);
	return [
		pool ? `Pool: ${pool.name}` : "No pool: servers keep their own",
		packs.length > 0 ? `Game modes: ${packs.join(", ")}` : "No game modes",
		countLabel(template.pluginCount, "plugin"),
		countLabel(template.settingCount, "setting"),
	].join(" · ");
}

function namesOf(
	ids: readonly string[],
	all: readonly { id: string; name: string }[]
): string[] {
	const names = new Map(all.map((item) => [item.id, item.name]));
	return ids.flatMap((id) => names.get(id) ?? []);
}

function shortList(names: readonly string[]): string {
	const more = names.length - NAMES_SHOWN;
	return more > 0
		? `${names.slice(0, NAMES_SHOWN).join(", ")} and ${more} more`
		: names.join(", ");
}

/** "On: a, b. Off: c.", without the parts that have no names. */
const sentences = (parts: readonly (readonly [string, readonly string[]])[]) =>
	parts
		.filter(([, names]) => names.length > 0)
		.map(([word, names]) => `${word}: ${shortList(names)}.`)
		.join(" ");

export interface TemplateChange {
	label: string;
	text: string;
}

type Parts = Pick<
	ServerTemplate,
	"id" | "packIds" | "plugins" | "poolId" | "settings"
>;

type MissionPools = readonly Pick<
	MissionPoolSummary,
	"id" | "name" | "serverIds" | "templateIds"
>[];

function pluginText(from: Parts | null, to: Parts | null): string {
	const key = (name: string) => name.toLowerCase();
	const before = new Map(from?.plugins.map((p) => [key(p.name), p.on]));
	const after = new Set(to?.plugins.map((p) => key(p.name)));
	const changed = (to?.plugins ?? []).filter(
		(p) => before.get(key(p.name)) !== p.on
	);
	return sentences([
		["On", changed.filter((p) => p.on).map((p) => p.name)],
		["Off", changed.filter((p) => !p.on).map((p) => p.name)],
		[
			"No longer set by a template",
			(from?.plugins ?? [])
				.filter((p) => !after.has(key(p.name)))
				.map((p) => p.name),
		],
	]);
}

function settingText(from: Parts | null, to: Parts | null): string {
	const before = new Map(from?.settings.map((s) => [s.name, s.value]));
	const after = new Set(to?.settings.map((s) => s.name));
	return sentences([
		[
			"Set",
			(to?.settings ?? [])
				.filter((s) => before.get(s.name) !== s.value)
				.map((s) => `${s.name} ${s.value}`),
		],
		[
			"No longer set by a template",
			(from?.settings ?? [])
				.filter((s) => !after.has(s.name))
				.map((s) => s.name),
		],
	]);
}

function missionText(
	from: Parts | null,
	to: Parts | null,
	serverId: string,
	pools: MissionPools
): string {
	// A mission pool of the server itself stays on top of the template's.
	if (pools.some((pool) => pool.serverIds.includes(serverId))) {
		return "";
	}
	const poolOf = (parts: Parts | null) =>
		parts
			? pools.find((pool) => pool.templateIds.includes(parts.id))
			: undefined;
	const next = poolOf(to);
	return poolOf(from)?.id === next?.id
		? ""
		: (next?.name ?? "The one for all servers");
}

/**
 * What the server gets that it does not have now when it goes from one
 * template to another (null: none). Only what differs; empty when nothing does.
 */
export function templateChanges({
	from,
	list,
	missionPools,
	serverId,
	to,
}: {
	from: Parts | null;
	list: Pick<ServerTemplateList, "packs" | "pools">;
	missionPools: MissionPools;
	serverId: string;
	to: Parts | null;
}): TemplateChange[] {
	const packs = (ids: readonly string[], others: readonly string[]) =>
		namesOf(
			ids.filter((id) => !others.includes(id)),
			list.packs
		);
	const poolId = to?.poolId ?? null;
	const pool = list.pools.find((p) => p.id === poolId);
	const had = from?.packIds ?? [];
	const gets = to?.packIds ?? [];
	return [
		{
			label: "Map pool",
			text:
				poolId === (from?.poolId ?? null)
					? ""
					: (pool?.name ?? "None: the server keeps its own map rotation"),
		},
		{
			label: "Game modes",
			text: sentences([
				["Added", packs(gets, had)],
				["Removed", packs(had, gets)],
			]),
		},
		{ label: "Plugins", text: pluginText(from, to) },
		{ label: "Settings", text: settingText(from, to) },
		{
			label: "Mission pool",
			text: missionText(from, to, serverId, missionPools),
		},
	].filter((change) => change.text !== "");
}
