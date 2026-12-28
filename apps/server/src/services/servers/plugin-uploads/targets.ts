// Which servers an uploaded plugin goes to (titantf/titan#1749): picked one by
// one, by server template, or by game mode. On a server that has it only
// through a game mode of its template it loads on that mode's maps alone.
// A plugin of a sponsor (titantf/titan#672) goes to the one server it was
// uploaded for, and only while that owner sponsors it.
import { packForMap } from "@hype/contracts/staff-server-configs";
import {
	GameServerModel,
	type mongoose,
	type PluginUploadRow,
	ServerConfigModel,
	ServerPluginsModel,
	ServerTemplateModel,
} from "@hype/db";

import { STAFF_PLACE_FIELDS } from "../format";
import { liveOwners } from "../sponsored/live-rows";
import { pluginLists, type TemplateDoc } from "../templates/lookup";
import { pluginSwitches } from "../templates/resolve";

type Id = mongoose.Types.ObjectId;

export interface GroundServer {
	_id: Id;
	address: string;
	alias?: string | null;
	countryId?: string | null;
	flagId?: string | null;
	region?: string | null;
}
interface GroundPack {
	_id: Id;
	matches: string[];
	name: string;
	updatedAt?: Date | null;
}
export interface ReportDoc {
	off?: string[];
	plugins?: { error: string; file: string; status: string }[];
	reportedAt?: Date | null;
	serverId: Id;
}

/** The servers, templates, game modes and reports the reads below share. */
export interface Ground {
	/** The plugins on and off for all servers, and as exceptions. */
	lists: Awaited<ReturnType<typeof pluginLists>>;
	packs: GroundPack[];
	reports: Map<string, ReportDoc>;
	servers: GroundServer[];
	/** The owner of each server that is sponsored now, both by id. */
	sponsors: Map<string, string>;
	templateOf: Map<string, TemplateDoc>;
	templates: TemplateDoc[];
}

/**
 * Everything, or what matters for one server. The reads run side by side, so it
 * never runs on the session of a transaction.
 */
export async function loadGround(serverId: Id | null = null): Promise<Ground> {
	const [servers, templates, packs, reports, lists, sponsors] =
		await Promise.all([
			GameServerModel.find(serverId ? { _id: serverId } : {})
				.select(STAFF_PLACE_FIELDS)
				.lean<GroundServer[]>(),
			ServerTemplateModel.find(serverId ? { serverIds: serverId } : {}).lean<
				TemplateDoc[]
			>(),
			ServerConfigModel.find({ kind: "pack" })
				.select("matches name updatedAt")
				.lean<GroundPack[]>(),
			ServerPluginsModel.find(serverId ? { serverId } : {})
				.select("off plugins reportedAt serverId")
				.lean<ReportDoc[]>(),
			pluginLists(serverId ?? undefined),
			liveOwners(serverId),
		]);
	const templateOf = new Map<string, TemplateDoc>();
	for (const template of templates) {
		for (const id of template.serverIds) {
			templateOf.set(String(id), template);
		}
	}
	return {
		lists,
		packs,
		reports: new Map(reports.map((doc) => [String(doc.serverId), doc])),
		servers,
		sponsors,
		templateOf,
		templates,
	};
}

/** The game modes of a server: the ones its template picks. */
export function packsOf(ground: Ground, serverId: string): GroundPack[] {
	const mine = new Set(ground.templateOf.get(serverId)?.packIds.map(String));
	return ground.packs.filter(({ _id }) => mine.has(String(_id)));
}

export type UploadMode = "always" | "mode";
type Targets = Pick<
	PluginUploadRow,
	"packIds" | "serverIds" | "sponsor" | "templateIds"
>;

const has = (list: readonly Id[], id: string) =>
	list.some((item) => String(item) === id);

/** How a server gets an upload; null when it does not. */
export function modeOn(
	targets: Targets,
	serverId: string,
	ground: Ground
): UploadMode | null {
	const { sponsor } = targets;
	if (sponsor) {
		return String(sponsor.serverId) === serverId &&
			ground.sponsors.get(serverId) === String(sponsor.ownerId)
			? "always"
			: null;
	}
	const template = ground.templateOf.get(serverId);
	if (
		has(targets.serverIds, serverId) ||
		(template && has(targets.templateIds, String(template._id)))
	) {
		return "always";
	}
	return packsOf(ground, serverId).some(({ _id }) =>
		has(targets.packIds, String(_id))
	)
		? "mode"
		: null;
}

/** Is this map one of the upload's game modes on this server? */
export function onModeMap(
	targets: Targets,
	serverId: string,
	map: string,
	ground: Ground
): boolean {
	const pack = packForMap(packsOf(ground, serverId), map);
	return pack !== null && has(targets.packIds, String(pack._id));
}

/**
 * Did staff save something after its report that says what loads: the upload,
 * the plugins of all servers, the server's exceptions, its template or this
 * map's game mode?
 */
export function changedSinceReport(
	upload: Pick<PluginUploadRow, "updatedAt">,
	serverId: string,
	map: string,
	ground: Ground
): boolean {
	const reportedAt = ground.reports.get(serverId)?.reportedAt;
	const saves = [
		upload.updatedAt,
		...ground.lists.changedAt(serverId),
		ground.templateOf.get(serverId)?.updatedAt,
		packForMap(packsOf(ground, serverId), map)?.updatedAt,
	];
	return saves.some((at) => at && reportedAt && at > reportedAt);
}

/** Every server an upload goes to. */
export const serversOf = (targets: Targets, ground: Ground): string[] =>
	ground.servers
		.map(({ _id }) => String(_id))
		.filter((id) => modeOn(targets, id, ground) !== null);

/** Lowercase plugin files that are off on a server, on any level. */
export function offOn(ground: Ground, serverId: string): Set<string> {
	const report = ground.reports.get(serverId);
	const { off } = pluginSwitches({
		all: ground.lists.all,
		flags: ground.lists.flags,
		own: report?.off ?? [],
		reported: report?.reportedAt
			? (report.plugins ?? []).map(({ file }) => file)
			: null,
		server: ground.lists.serverOf(serverId),
		template: ground.templateOf.get(serverId)?.plugins ?? [],
	});
	return new Set(off.map(({ file }) => file.toLowerCase()));
}
