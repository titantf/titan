// Reads of server templates the other server screens share (titantf/titan#690):
// the template of one server, and of every server, for the pool, plugin and
// config reads, and the plugin lists of the levels around it (#1746) with the
// plugins of the feature flags that are off (#329).
// Writes: ../templates.ts and ../configs.ts.
import { pluginsOffByFlags } from "@hype/contracts/flag-registry";
import {
	ALL_SERVERS_KEY,
	type ConfigPlugin,
	type ConfigSetting,
	serverKey,
} from "@hype/contracts/staff-server-configs";
import {
	type mongoose,
	ServerConfigModel,
	ServerPluginsModel,
	ServerTemplateModel,
} from "@hype/db";
import type { TemplateRef } from "@hype/game-contract";

import { getFlags } from "../../core/flags";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** A stored template. */
export interface TemplateDoc {
	_id: Id;
	description: string;
	name: string;
	packIds: Id[];
	plugins: ConfigPlugin[];
	poolId: Id | null;
	revision: number;
	serverIds: Id[];
	settings: ConfigSetting[];
	/** Missing on a template stored before #1746. */
	sponsorPick?: boolean;
	updatedAt: Date;
}

/** The template a server is on; null when none. */
export function templateOfServer(
	serverId: Id | string,
	session?: Session
): Promise<TemplateDoc | null> {
	return ServerTemplateModel.findOne({ serverIds: serverId })
		.session(session ?? null)
		.lean<TemplateDoc>()
		.exec();
}

/** Every template by the id of each of its servers. */
export async function templatesByServer(): Promise<Map<string, TemplateDoc>> {
	const docs = await ServerTemplateModel.find().lean<TemplateDoc[]>();
	const out = new Map<string, TemplateDoc>();
	for (const doc of docs) {
		for (const serverId of doc.serverIds) {
			out.set(String(serverId), doc);
		}
	}
	return out;
}

export const templateRef = (doc: TemplateDoc): TemplateRef => ({
	id: String(doc._id),
	name: doc.name,
	revision: doc.revision,
});

/**
 * The plugin lists that hold on every map of a server: the ones of all
 * servers, the server's exceptions and the plugins of features that are off.
 * `serverId` left out: of every server. `changedAt`: when staff last saved the
 * first two for a server.
 */
export async function pluginLists(serverId?: Id | string): Promise<{
	all: readonly ConfigPlugin[];
	changedAt: (id: Id | string) => (Date | undefined)[];
	flags: readonly string[];
	serverOf: (id: Id | string) => readonly ConfigPlugin[];
}> {
	const [docs, flags] = await Promise.all([
		ServerConfigModel.find(
			serverId === undefined
				? { kind: { $in: ["all", "server"] } }
				: { key: { $in: [ALL_SERVERS_KEY, serverKey(String(serverId))] } }
		)
			.select("key plugins updatedAt")
			.lean<{ key: string; plugins: ConfigPlugin[]; updatedAt?: Date }[]>(),
		getFlags(),
	]);
	const byKey = new Map(docs.map((doc) => [doc.key, doc]));
	return {
		all: byKey.get(ALL_SERVERS_KEY)?.plugins ?? [],
		changedAt: (id) =>
			[ALL_SERVERS_KEY, serverKey(String(id))].map(
				(key) => byKey.get(key)?.updatedAt
			),
		flags: pluginsOffByFlags(flags),
		serverOf: (id) => byKey.get(serverKey(String(id)))?.plugins ?? [],
	};
}

/**
 * Tell these servers what is on or off changed (their template, all servers
 * or their exceptions): the revision of
 * GET /plugins/wanted goes up, so the server reads the new off list.
 */
export async function noteTemplateChange(
	serverIds: readonly (Id | string)[],
	session: Session
): Promise<void> {
	if (serverIds.length === 0) {
		return;
	}
	await ServerPluginsModel.bulkWrite(
		serverIds.map((serverId) => ({
			updateOne: {
				filter: { serverId },
				update: { $inc: { templateChanges: 1 } },
				upsert: true,
			},
		})),
		{ session }
	);
}
