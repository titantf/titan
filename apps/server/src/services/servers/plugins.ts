// The plugins of each game server (titantf/titan#690). A server reports what
// SourceMod loaded at every map start and reads the files that are off; it
// moves those to `plugins/disabled/` at the next map change. Staff see the
// last report in the admin panel (Servers > Plugins). What is off comes from
// the All servers template, the server's template and its exceptions
// (./templates, titantf/titan#1746), and from the feature flags that belong to a
// plugin (titantf/titan#329); nothing is switched here. Core plugins are never
// off, nor is one that another plugin of the server needs.
import type {
	PluginServerList,
	PluginServerSummary,
	ServerPlugin,
	ServerPluginList,
	ServerPluginStatus,
} from "@hype/contracts/staff-server-plugins";
import { GameServerModel, type mongoose, ServerPluginsModel } from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";
import {
	isCorePlugin,
	isSwitchablePlugin,
	type PluginReportEntry,
	type PluginWantedResponse,
	type TemplateApplied,
} from "@hype/game-contract";

import { notFound } from "../../lib/errors";
import { byPlace, STAFF_PLACE_FIELDS, staffPlace } from "./format";
import { liveHostnames } from "./live-names";
import {
	pluginLists,
	type TemplateDoc,
	templateOfServer,
	templateRef,
	templatesByServer,
} from "./templates/lookup";
import {
	type OffPlugin,
	type PluginSwitches,
	pluginSwitches,
} from "./templates/resolve";

type Id = mongoose.Types.ObjectId;

/** A read of the same revision is written at most once a minute. */
const READ_WRITE_MS = 60_000;

interface ReportedPlugin {
	error: string;
	file: string;
	name: string;
	status: ServerPluginStatus;
	version: string;
}

interface PluginsDoc {
	_id: Id;
	off: string[];
	plugins: ReportedPlugin[];
	readAt: Date | null;
	readRevision: number | null;
	reportedAt: Date | null;
	reportedTemplateId?: Id | null;
	reportedTemplateRevision?: number | null;
	revision: number;
	serverId: Id;
	templateChanges?: number;
}

interface ServerRow {
	_id: Id;
	address: string;
	alias?: string | null;
	countryId?: string | null;
	enabled?: boolean | null;
	flagId?: string | null;
	region?: string | null;
}

const SERVER_FIELDS = `${STAFF_PLACE_FIELDS} enabled`;
const iso = (date: Date | null | undefined) => date?.toISOString() ?? null;

/** The `revision` the server reads: old switches plus every change since. */
const revisionOf = (doc: PluginsDoc | null) =>
	(doc?.revision ?? 0) + (doc?.templateChanges ?? 0);

/** What is off on a server, from every level that holds on all its maps. */
const switchesOf = (
	serverId: Id,
	doc: PluginsDoc | null,
	template: TemplateDoc | null,
	lists: Awaited<ReturnType<typeof pluginLists>>
): PluginSwitches =>
	pluginSwitches({
		all: lists.all,
		flags: lists.flags,
		own: doc?.off ?? [],
		reported: doc?.reportedAt ? doc.plugins.map(({ file }) => file) : null,
		server: lists.serverOf(serverId),
		template: template?.plugins ?? [],
	});

/* ------------------------------- game server ------------------------------- */

/**
 * POST /api/game/v1/plugins/report: replaces the server's last report.
 * `template`: what the server applied at this map start (null or left out:
 * none, or a server without templates).
 */
export async function recordPluginReport(
	serverId: Id,
	plugins: readonly PluginReportEntry[],
	template?: TemplateApplied | null,
	now = new Date()
): Promise<void> {
	const known = template && isObjectIdString(template.id) ? template : null;
	await ServerPluginsModel.updateOne(
		{ serverId },
		{
			$set: {
				plugins,
				reportedAt: now,
				reportedTemplateId: known?.id ?? null,
				reportedTemplateRevision: known?.revision ?? null,
			},
		},
		{ upsert: true }
	);
}

/** What is off on all maps of a server, and the level that has it off. */
export async function offOnServer(
	serverId: Id,
	template: TemplateDoc | null
): Promise<OffPlugin[]> {
	const [doc, lists] = await Promise.all([
		ServerPluginsModel.findOne({ serverId }).lean<PluginsDoc>(),
		pluginLists(serverId),
	]);
	return switchesOf(serverId, doc, template, lists).off;
}

/** GET /api/game/v1/plugins/wanted: the files that are off on this server. */
export async function wantedPlugins(
	serverId: Id,
	now = new Date()
): Promise<PluginWantedResponse> {
	const [doc, template, lists] = await Promise.all([
		ServerPluginsModel.findOne({ serverId }).lean<PluginsDoc>(),
		templateOfServer(serverId),
		pluginLists(serverId),
	]);
	const revision = revisionOf(doc);
	const age = now.getTime() - (doc?.readAt?.getTime() ?? 0);
	if (doc?.readRevision !== revision || age >= READ_WRITE_MS) {
		await ServerPluginsModel.updateOne(
			{ serverId },
			{ $set: { readAt: now, readRevision: revision } },
			{ upsert: true }
		);
	}
	// The server finds a plugin by its exact file name, whatever case staff typed.
	const ownName = new Map(
		doc?.plugins.map(({ file }) => [file.toLowerCase(), file])
	);
	return {
		off: switchesOf(serverId, doc, template, lists).off.map(
			({ file }) => ownName.get(file.toLowerCase()) ?? file
		),
		revision,
		template: template ? templateRef(template) : null,
	};
}

/* ---------------------------------- staff ---------------------------------- */

/** Has the server still to apply what staff want for this file? */
const isPending = (status: ServerPluginStatus | null, off: boolean) =>
	off ? status === "running" || status === "failed" : status === "disabled";

function pluginsOf(
	doc: PluginsDoc | null,
	{ kept, off }: PluginSwitches
): ServerPlugin[] {
	const offFrom = new Map(
		off.map(({ file, from }) => [file.toLowerCase(), from])
	);
	const rows: ServerPlugin[] = (doc?.plugins ?? []).map((plugin) => {
		const from = offFrom.get(plugin.file.toLowerCase()) ?? null;
		return {
			core: isCorePlugin(plugin.file),
			error: plugin.error,
			file: plugin.file,
			name: plugin.name,
			neededBy: [...(kept.get(plugin.file.toLowerCase()) ?? [])],
			offFrom: from,
			pending: isPending(plugin.status, from !== null),
			status: plugin.status,
			switchable: isSwitchablePlugin(plugin.file),
			version: plugin.version,
			wantedOff: from !== null,
		};
	});
	const reported = new Set(rows.map((row) => row.file.toLowerCase()));
	for (const { file, from } of off) {
		if (!reported.has(file.toLowerCase())) {
			rows.push({
				core: false,
				error: "",
				file,
				name: "",
				neededBy: [],
				offFrom: from,
				pending: false,
				status: null,
				switchable: true,
				version: "",
				wantedOff: true,
			});
		}
	}
	return rows.sort((a, b) =>
		a.file.localeCompare(b.file, "en", { sensitivity: "base" })
	);
}

function summaryOf(
	server: ServerRow,
	doc: PluginsDoc | null,
	template: TemplateDoc | null,
	switches: PluginSwitches,
	hostname?: string
): PluginServerSummary {
	const counts: Record<ServerPluginStatus, number> = {
		disabled: 0,
		failed: 0,
		running: 0,
	};
	for (const plugin of doc?.plugins ?? []) {
		counts[plugin.status] += 1;
	}
	const pending = pluginsOf(doc, switches).filter((plugin) => plugin.pending);
	return {
		...staffPlace(server, hostname),
		counts,
		enabled: server.enabled !== false,
		id: String(server._id),
		offCount: switches.off.length,
		pending: pending.length,
		readAt: iso(doc?.readAt),
		readRevision: doc?.readRevision ?? null,
		reportedAt: iso(doc?.reportedAt),
		revision: revisionOf(doc),
		template: template
			? { id: String(template._id), name: template.name }
			: null,
	};
}

/** Every game server with a summary of its last report. */
export async function listPluginServers(): Promise<PluginServerList> {
	const [servers, docs, names, templates, lists] = await Promise.all([
		GameServerModel.find().select(SERVER_FIELDS).lean<ServerRow[]>(),
		ServerPluginsModel.find().lean<PluginsDoc[]>(),
		liveHostnames(),
		templatesByServer(),
		pluginLists(),
	]);
	const docOf = new Map(docs.map((doc) => [String(doc.serverId), doc]));
	return {
		items: servers
			.map((server) => {
				const id = String(server._id);
				const doc = docOf.get(id) ?? null;
				const template = templates.get(id) ?? null;
				return summaryOf(
					server,
					doc,
					template,
					switchesOf(server._id, doc, template, lists),
					names.get(id)
				);
			})
			.sort(byPlace),
	};
}

async function serverOrThrow(id: string) {
	const server = await GameServerModel.findById(id)
		.select(SERVER_FIELDS)
		.lean<ServerRow>();
	if (!server) {
		throw notFound("Game server not found");
	}
	return server;
}

/** One server's plugins: its last report, and what is off and where. */
export async function serverPlugins(id: string): Promise<ServerPluginList> {
	const server = await serverOrThrow(id);
	const [doc, names, template, lists] = await Promise.all([
		ServerPluginsModel.findOne({ serverId: server._id }).lean<PluginsDoc>(),
		liveHostnames(),
		templateOfServer(server._id),
		pluginLists(server._id),
	]);
	const switches = switchesOf(server._id, doc, template, lists);
	return {
		plugins: pluginsOf(doc, switches),
		server: summaryOf(
			server,
			doc,
			template,
			switches,
			names.get(String(server._id))
		),
	};
}
