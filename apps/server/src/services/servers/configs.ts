// Game modes and server configs: the plugins and settings of all servers, of a
// game mode and of one server, edited in the admin panel (Servers > Templates
// and a server's own page, titantf/titan#1746). Every save is a new revision
// with a stored version, so it can be undone. A server on a server template
// reads what holds on its map from GET /configs/current
// (./templates/game-read); the others keep their own files. Which servers use
// a game mode is said by the templates, not here.
import {
	ALL_SERVERS_KEY,
	CONFIG_VERSIONS_KEPT,
	type ConfigContent,
	type ConfigKind,
	cleanPlugin,
	configProblem,
	packKey,
	packsClash,
	parseConfigKey,
	type ResolvedConfig,
	resolveConfig,
	type ServerConfig,
	type ServerConfigVersion,
	serverKey,
} from "@hype/contracts/staff-server-configs";
import {
	GameServerModel,
	mongoose,
	PluginUploadModel,
	ServerConfigModel,
	ServerConfigVersionModel,
	ServerTemplateModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { badRequest, DomainError, HttpError, notFound } from "../../lib/errors";
import { describeConfigChange } from "./configs/changes";
import {
	type ConfigDoc,
	changedError,
	configGone,
	contentOf,
	EMPTY,
	getConfig,
	type LogSave,
	PACK_IN_USE,
	PACK_NAME_TAKEN,
	PACKS_CLASH,
	targetOf,
	toConfig,
} from "./configs/shared";
import {
	noteTemplateChange,
	type TemplateDoc,
	templateOfServer,
} from "./templates/lookup";
import type { MayChange } from "./templates/shared";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** The content as stored, or 400 in words staff can act on. */
function checked(content: ConfigContent, kind: ConfigKind): ConfigContent {
	const plugins = (list: ConfigContent["plugins"]) =>
		list.map(({ name, on }) => ({ name: cleanPlugin(name), on }));
	const clean: ConfigContent = {
		...content,
		maps: content.maps.map((entry) => ({
			...entry,
			plugins: plugins(entry.plugins),
		})),
		name: kind === "pack" ? content.name : "",
		plugins: plugins(content.plugins),
	};
	const problem = configProblem(clean, kind);
	if (problem) {
		throw badRequest(problem);
	}
	return clean;
}

async function duplicateAs409<T>(name: string, save: () => Promise<T>) {
	try {
		return await save();
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		// Not the name: two people saved the first version of one config.
		const taken = name
			? await ServerConfigModel.exists({ kind: "pack", name }).collation({
					locale: "en",
					strength: 2,
				})
			: null;
		if (!taken) {
			throw changedError();
		}
		// biome-ignore lint/style/useErrorCause: `cause` is the 5th constructor argument
		throw new DomainError(
			409,
			PACK_NAME_TAKEN.code,
			`There is already a game mode named ${name}`,
			undefined,
			{ cause: error }
		);
	}
}

/** Store the saved state as a version and drop the oldest ones over the limit. */
async function keepVersion(doc: ConfigDoc, change: string, session: Session) {
	await ServerConfigVersionModel.create(
		[
			{
				...contentOf(doc),
				change: change.slice(0, 500),
				configKey: doc.key,
				revision: doc.revision,
			},
		],
		{ session }
	);
	await ServerConfigVersionModel.deleteMany(
		{
			configKey: doc.key,
			revision: { $lte: doc.revision - CONFIG_VERSIONS_KEPT },
		},
		{ session }
	);
}

/**
 * Refuse a game mode that shares a map entry with another one of a template
 * that uses both. The others are written too, so two saves at once cannot both
 * pass: the second one runs again and sees the first. A template save writes
 * its game modes the same way (./templates/shared).
 */
async function refuseClash(
	mode: { _id: Id; matches: readonly string[]; name: string },
	session: Session
) {
	const templates = await ServerTemplateModel.find({ packIds: mode._id })
		.select("packIds")
		.session(session)
		.lean<Pick<TemplateDoc, "_id" | "packIds">[]>();
	const others = {
		_id: { $in: templates.flatMap((t) => t.packIds), $ne: mode._id },
		kind: "pack" as const,
	};
	await ServerConfigModel.updateMany(
		others,
		{ $inc: { packChecks: 1 } },
		{ session, timestamps: false }
	);
	const rivals = await ServerConfigModel.find(others)
		.select("name matches")
		.session(session)
		.lean();
	for (const rival of rivals) {
		const match = packsClash(rival, mode);
		if (match) {
			throw new HttpError(
				409,
				PACKS_CLASH.code,
				`${mode.name} and ${rival.name} are both for ${match} in the same template`
			);
		}
	}
}

/**
 * The servers a save of this config reaches: every server for all servers, the
 * servers of the templates that use the game mode, or the one server.
 */
async function serversReached(
	key: string,
	before: ConfigDoc | null,
	session: Session
): Promise<string[]> {
	const parsed = parseConfigKey(key);
	if (parsed?.kind === "server") {
		return parsed.id ? [parsed.id] : [];
	}
	if (parsed?.kind === "pack") {
		const templates = await ServerTemplateModel.find({ packIds: before?._id })
			.select("serverIds")
			.session(session)
			.lean<Pick<TemplateDoc, "_id" | "serverIds">[]>();
		return templates.flatMap((t) => t.serverIds.map(String));
	}
	const registry = await GameServerModel.find()
		.select("_id")
		.session(session)
		.lean();
	return registry.map((row) => String(row._id));
}

export function createPack(
	input: ConfigContent,
	log: LogSave
): Promise<ServerConfig> {
	const content = checked(input, "pack");
	return duplicateAs409(input.name, async () => {
		const doc = await withTransaction(async (session) => {
			const _id = new mongoose.Types.ObjectId();
			const [created] = await ServerConfigModel.create(
				[{ ...content, _id, key: packKey(String(_id)), kind: "pack" }],
				{ session }
			);
			const saved = (
				created as NonNullable<typeof created>
			).toObject<ConfigDoc>();
			await keepVersion(saved, "created the game mode", session);
			await log(`created game mode ${saved.name} (${saved.key})`, session);
			return saved;
		});
		return toConfig(doc, doc.name);
	});
}

/** How the staff log names a config. */
const logName = (kind: ConfigKind, name: string) =>
	({
		all: "the config of all servers",
		pack: `game mode ${name}`,
		server: `the config of server ${name}`,
	})[kind];

/**
 * Save `next` over revision `revision` (0 = the first save). A config somebody
 * else saved in between answers 409. `mayChange` gets the servers the save
 * reaches and throws to refuse. `undoOf` is the version a restore goes back to.
 */
export async function saveConfig(
	key: string,
	revision: number,
	next: Partial<ConfigContent>,
	log: LogSave,
	mayChange?: MayChange,
	undoOf?: number
): Promise<ServerConfig> {
	const target = await targetOf(key);
	await duplicateAs409(next.name ?? "", () =>
		withTransaction((session) =>
			saveInSession(
				{ key, kind: target.kind, name: target.name ?? null },
				{ log, mayChange, next, revision, undoOf },
				session
			)
		)
	);
	return getConfig(key);
}

interface SaveRequest {
	log: LogSave;
	mayChange?: MayChange;
	next: Partial<ConfigContent>;
	revision: number;
	undoOf?: number;
}

/** Store `content` as the next revision; undefined when somebody saved first. */
async function writeRevision(
	key: string,
	kind: ConfigKind,
	before: ConfigDoc | null,
	content: ConfigContent,
	session: Session
): Promise<ConfigDoc | undefined> {
	if (before) {
		const after = await ServerConfigModel.findOneAndUpdate(
			{ key, revision: before.revision },
			{ $inc: { revision: 1 }, $set: content },
			{ returnDocument: "after", session }
		).lean<ConfigDoc>();
		return after ?? undefined;
	}
	const [created] = await ServerConfigModel.create(
		[{ ...content, key, kind }],
		{ session }
	);
	return created?.toObject<ConfigDoc>();
}

async function saveInSession(
	target: { key: string; kind: ConfigKind; name: string | null },
	{ log, mayChange, next, revision, undoOf }: SaveRequest,
	session: Session
): Promise<void> {
	const { key, kind } = target;
	const before = await ServerConfigModel.findOne({ key })
		.session(session)
		.lean<ConfigDoc>();
	if (kind === "pack" && !before) {
		throw configGone();
	}
	if ((before?.revision ?? 0) !== revision) {
		throw changedError();
	}
	const reached = await serversReached(key, before, session);
	await mayChange?.(reached);
	const old = before ? contentOf(before) : EMPTY;
	const content = checked({ ...old, ...next }, kind);
	const change = describeConfigChange(old, content);
	if (!change) {
		return;
	}
	if (before && kind === "pack" && next.matches) {
		await refuseClash({ ...content, _id: before._id }, session);
	}
	const after = await writeRevision(key, kind, before, content, session);
	if (!after) {
		throw changedError();
	}
	const text = undoOf ? `went back to version ${undoOf}: ${change}` : change;
	await keepVersion(after, text, session);
	// The off list of a game mode is read per map; the others hold on every map.
	if (kind !== "pack") {
		await noteTemplateChange(reached, session);
	}
	await log(
		`edited ${logName(kind, target.name ?? old.name)} (${key}): ${text}`,
		session
	);
}

export async function listVersions(
	key: string
): Promise<ServerConfigVersion[]> {
	await getConfig(key);
	const rows = await ServerConfigVersionModel.find({ configKey: key })
		.select("change createdAt revision")
		.sort({ revision: -1 })
		.limit(CONFIG_VERSIONS_KEPT)
		.lean();
	return rows.map(({ change, createdAt, revision }) => ({
		change,
		createdAt: createdAt?.toISOString() ?? null,
		revision,
	}));
}

/** Make an older version the current one, as a new revision. */
export async function restoreVersion(
	key: string,
	revision: number,
	version: number,
	log: LogSave,
	mayChange?: MayChange
): Promise<ServerConfig> {
	const old = await ServerConfigVersionModel.findOne({
		configKey: key,
		revision: version,
	}).lean<ConfigContent>();
	if (!old) {
		await targetOf(key);
		throw notFound("This version is no longer kept");
	}
	return saveConfig(key, revision, contentOf(old), log, mayChange, version);
}

export function deletePack(key: string, log: LogSave): Promise<void> {
	if (parseConfigKey(key)?.kind !== "pack") {
		throw badRequest("Only a game mode can be deleted");
	}
	return withTransaction(async (session) => {
		const doc = await ServerConfigModel.findOne({ key })
			.session(session)
			.lean<ConfigDoc>();
		if (!doc) {
			throw configGone();
		}
		const template = await ServerTemplateModel.exists({
			packIds: doc._id,
		}).session(session);
		if (template) {
			throw new HttpError(
				409,
				PACK_IN_USE.code,
				"A template uses this game mode. Take it off the template first."
			);
		}
		await ServerConfigModel.deleteOne({ key }, { session });
		await ServerConfigVersionModel.deleteMany({ configKey: key }, { session });
		await PluginUploadModel.updateMany(
			{ packIds: doc._id },
			{ $pull: { packIds: doc._id } },
			{ session, timestamps: false }
		);
		await log(`deleted game mode ${doc.name} (${key})`, session);
	});
}

/** What a server would run on a map, and where each value comes from. */
export async function configResult(
	serverId: string,
	map: string
): Promise<ResolvedConfig> {
	await targetOf(serverKey(serverId));
	return configFor(serverId, map, await templateOfServer(serverId));
}

/**
 * The levels of a server on a map: all servers, its template, the game modes
 * of its template, the server, the map.
 */
export async function configFor(
	serverId: Id | string,
	map: string,
	template: TemplateDoc | null
): Promise<ResolvedConfig> {
	const key = serverKey(String(serverId));
	const docs = await ServerConfigModel.find({
		$or: [
			{ key: { $in: [ALL_SERVERS_KEY, key] } },
			...(template
				? [{ _id: { $in: template.packIds }, kind: "pack" as const }]
				: []),
		],
	})
		.sort({ key: 1 })
		.lean<ConfigDoc[]>();
	return resolveConfig({
		all: docs.find((doc) => doc.kind === "all") ?? null,
		map,
		packs: docs.filter((doc) => doc.kind === "pack"),
		server: docs.find((doc) => doc.kind === "server") ?? null,
		template: template
			? {
					id: String(template._id),
					name: template.name,
					plugins: template.plugins,
					settings: template.settings,
				}
			: null,
	});
}
