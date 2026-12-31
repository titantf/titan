// Server templates (titantf/titan#690): a map pool, plugins, settings and
// game modes that staff give to game servers in the admin panel. A server is
// on one template at most; an edit reaches every server of the template at
// its next map change (the game reads: ./templates/game-read, the rules:
// ./templates/resolve). Every save is a new revision with a stored version,
// so it can be undone. Sponsors pick from the templates staff marked for them
// (./templates/sponsor).
import {
	type ServerTemplate,
	type ServerTemplateList,
	type ServerTemplateVersion,
	TEMPLATE_VERSIONS_KEPT,
	type TemplateContent,
} from "@hype/contracts/staff-server-templates";
import {
	GameServerModel,
	MapPoolModel,
	MissionPoolModel,
	mongoose,
	PluginUploadModel,
	ServerConfigModel,
	ServerPluginsModel,
	ServerTemplateModel,
	ServerTemplateVersionModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { badRequest, HttpError, notFound } from "../../lib/errors";
import { byPlace, STAFF_PLACE_FIELDS, staffPlace } from "./format";
import { liveHostnames } from "./live-names";
import { assertSeen, type ServerListSave } from "./seen-list";
import { movedServers, placesNow } from "./server-moves";
import { describeTemplateChange } from "./templates/changes";
import { noteTemplateChange, type TemplateDoc } from "./templates/lookup";
import {
	checked,
	cleanContent,
	connectTargets,
	contentOf,
	ids,
	iso,
	keepVersion,
	type LogSave,
	type MayChange,
	nameTakenAs409,
	TEMPLATE_CHANGED,
	TEMPLATE_IN_USE,
	TEMPLATE_SERVERS_CHANGED,
	templateGone,
	toSummary,
	toTemplate,
} from "./templates/shared";

type Id = mongoose.Types.ObjectId;

export async function listTemplates(): Promise<ServerTemplateList> {
	const [docs, pools, packs, servers, reports, names] = await Promise.all([
		ServerTemplateModel.find()
			.sort({ name: 1 })
			.collation({ locale: "en", strength: 2 })
			.lean<TemplateDoc[]>(),
		MapPoolModel.find()
			.select("name")
			.sort({ name: 1 })
			.collation({ locale: "en", strength: 2 })
			.lean(),
		ServerConfigModel.find({ kind: "pack" })
			.select("matches name")
			.sort({ name: 1 })
			.collation({ locale: "en", strength: 2 })
			.lean(),
		GameServerModel.find().select(`${STAFF_PLACE_FIELDS} enabled`).lean(),
		ServerPluginsModel.find()
			.select("reportedAt reportedTemplateId reportedTemplateRevision serverId")
			.lean(),
		liveHostnames(),
	]);
	const templateOf = new Map<string, string>();
	for (const doc of docs) {
		for (const serverId of doc.serverIds) {
			templateOf.set(String(serverId), String(doc._id));
		}
	}
	const reportOf = new Map(reports.map((r) => [String(r.serverId), r]));
	return {
		items: docs.map(toSummary),
		packs: packs.map((pack) => ({
			id: String(pack._id),
			matches: pack.matches,
			name: pack.name,
		})),
		pools: pools.map((pool) => ({ id: String(pool._id), name: pool.name })),
		servers: servers
			.map((server) => {
				const id = String(server._id);
				const report = reportOf.get(id);
				return {
					...staffPlace(server, names.get(id)),
					enabled: server.enabled !== false,
					id,
					reportedAt: iso(report?.reportedAt),
					reportedTemplateId: report?.reportedTemplateId
						? String(report.reportedTemplateId)
						: null,
					reportedTemplateRevision: report?.reportedTemplateRevision ?? null,
					templateId: templateOf.get(id) ?? null,
				};
			})
			.sort(byPlace),
	};
}

export async function getTemplate(id: string): Promise<ServerTemplate> {
	const doc = await ServerTemplateModel.findById(id).lean<TemplateDoc>();
	if (!doc) {
		throw templateGone();
	}
	return toTemplate(doc);
}

export function createTemplate(
	input: TemplateContent,
	log: LogSave
): Promise<ServerTemplate> {
	const content = cleanContent(input);
	return nameTakenAs409(content.name, async () => {
		const doc = await withTransaction(async (session) => {
			await checked(content, session);
			const [created] = await ServerTemplateModel.create([content], {
				session,
			});
			const saved = (
				created as NonNullable<typeof created>
			).toObject<TemplateDoc>();
			await keepVersion(saved, "created the template", session);
			await log(
				`created server template ${saved.name} (${saved._id})`,
				session
			);
			return saved;
		});
		return toTemplate(doc);
	});
}

/**
 * Save `next` over revision `revision`. A template somebody else saved in
 * between answers 409, so no edit is lost without a word. Its servers read
 * the change at their next map change. `undoOf` is the version a restore goes
 * back to.
 */
export function saveTemplate(
	id: string,
	revision: number,
	next: Partial<TemplateContent>,
	log: LogSave,
	mayChange?: MayChange,
	undoOf?: number
): Promise<ServerTemplate> {
	return nameTakenAs409(next.name ?? "", async () => {
		const doc = await withTransaction(async (session) => {
			const before = await ServerTemplateModel.findById(id)
				.session(session)
				.lean<TemplateDoc>();
			if (!before) {
				throw templateGone();
			}
			if (before.revision !== revision) {
				throw new HttpError(
					409,
					TEMPLATE_CHANGED.code,
					"Somebody else saved this template. Reload it and make your change again."
				);
			}
			await mayChange?.(ids(before.serverIds));
			const old = contentOf(before);
			const content = cleanContent({ ...old, ...next });
			const { packNames, poolName } = await checked(content, session);
			const oldPacks = new Map(
				(
					await ServerConfigModel.find({ _id: { $in: old.packIds } })
						.select("name")
						.session(session)
						.lean()
				).map((pack) => [String(pack._id), pack.name])
			);
			const change = describeTemplateChange(
				old,
				content,
				() => poolName,
				(pack) => packNames.get(pack) ?? oldPacks.get(pack) ?? pack
			);
			if (!change) {
				return before;
			}
			const after = await ServerTemplateModel.findOneAndUpdate(
				{ _id: id, revision },
				{ $inc: { revision: 1 }, $set: content },
				{ returnDocument: "after", session }
			).lean<TemplateDoc>();
			if (!after) {
				throw templateGone();
			}
			const text = undoOf
				? `went back to version ${undoOf}: ${change}`
				: change;
			await keepVersion(after, text, session);
			await noteTemplateChange(after.serverIds, session);
			await log(
				`edited server template ${before.name} (${id}), r${after.revision} at the next map change: ${text}`,
				session
			);
			return after;
		});
		return toTemplate(doc);
	});
}

/** The id of an existing template, or 404. */
async function idOf(id: string): Promise<Id> {
	const found = await ServerTemplateModel.exists({ _id: id });
	if (!found) {
		throw templateGone();
	}
	return found._id as Id;
}

export async function listTemplateVersions(
	id: string
): Promise<ServerTemplateVersion[]> {
	const rows = await ServerTemplateVersionModel.find({
		templateId: await idOf(id),
	})
		.select("change createdAt revision")
		.sort({ revision: -1 })
		.limit(TEMPLATE_VERSIONS_KEPT)
		.lean();
	return rows.map((row) => ({
		change: row.change,
		createdAt: iso(row.createdAt),
		revision: row.revision,
	}));
}

/** Make an older version the current one, as a new revision. */
export async function restoreTemplateVersion(
	id: string,
	revision: number,
	version: number,
	log: LogSave,
	mayChange?: MayChange
): Promise<ServerTemplate> {
	const old = await ServerTemplateVersionModel.findOne({
		revision: version,
		templateId: await idOf(id),
	}).lean<TemplateDoc>();
	if (!old) {
		throw notFound("This version is no longer kept");
	}
	return saveTemplate(id, revision, contentOf(old), log, mayChange, version);
}

export function deleteTemplate(id: string, log: LogSave): Promise<void> {
	return withTransaction(async (session) => {
		const doc = await ServerTemplateModel.findById(id)
			.session(session)
			.lean<TemplateDoc>();
		if (!doc) {
			throw templateGone();
		}
		const used = await GameServerModel.exists({
			_id: { $in: doc.serverIds },
		}).session(session);
		if (used) {
			throw new HttpError(
				409,
				TEMPLATE_IN_USE.code,
				"A server is still on this template. Take the servers off it first."
			);
		}
		await ServerTemplateModel.deleteOne({ _id: doc._id }, { session });
		await ServerTemplateVersionModel.deleteMany(
			{ templateId: doc._id },
			{ session }
		);
		// Nothing keeps a place that is gone; what plays or runs stays the same.
		const gone = { templateIds: doc._id };
		const quiet = { session, timestamps: false };
		await MissionPoolModel.updateMany(gone, { $pull: gone }, quiet);
		await PluginUploadModel.updateMany(gone, { $pull: gone }, quiet);
		await log(`deleted server template ${doc.name} (${id})`, session);
	});
}

/**
 * May sponsors pick this template for their server? Kept outside the saved
 * versions, so it needs no revision and no server applies anything.
 * `mayChange` gets the servers on the template and throws to refuse.
 */
export function setSponsorPick(
	id: string,
	sponsorPick: boolean,
	log: LogSave,
	mayChange?: MayChange
): Promise<ServerTemplate> {
	return withTransaction(async (session) => {
		const before = await ServerTemplateModel.findByIdAndUpdate(
			id,
			{ $set: { sponsorPick } },
			{ returnDocument: "before", session, timestamps: false }
		).lean<TemplateDoc>();
		if (!before) {
			throw templateGone();
		}
		await mayChange?.(ids(before.serverIds));
		if ((before.sponsorPick ?? false) !== sponsorPick) {
			await log(
				`server template ${before.name} (${id}): sponsors ${sponsorPick ? "can" : "can no longer"} pick it`,
				session
			);
		}
		return toTemplate({ ...before, sponsorPick });
	});
}

/**
 * The servers on this template, as a whole list. A server is on one template
 * at most, so naming it here takes it off the template it had; a server left
 * out goes back to its own pool, plugins and configs. `mayChange` gets the
 * servers that would be put on or taken off and throws to refuse.
 */
export async function setTemplateServers(
	id: string,
	{ serverIds, was }: ServerListSave,
	log: LogSave,
	mayChange?: MayChange
): Promise<ServerTemplate> {
	const wanted = [...new Set(serverIds)];
	if (!wanted.every((server) => mongoose.isValidObjectId(server))) {
		throw badRequest("Not a game server id");
	}
	const named = await connectTargets();
	if (wanted.some((server) => !named.has(server))) {
		throw badRequest("One of these servers is no longer in the registry");
	}
	await withTransaction(async (session) => {
		const doc = await ServerTemplateModel.findById(id)
			.session(session)
			.lean<TemplateDoc>();
		if (!doc) {
			throw templateGone();
		}
		const had = new Set(ids(doc.serverIds));
		assertSeen(
			// The page does not show servers that left the registry.
			new Set([...had].filter((server) => named.has(server))),
			was,
			TEMPLATE_SERVERS_CHANGED,
			"Somebody changed which servers are on this template. Look again and save once more."
		);
		const on = wanted.filter((server) => !had.has(server));
		const off = [...had].filter((server) => !wanted.includes(server));
		await mayChange?.([...on, ...off]);
		if (on.length + off.length === 0) {
			return;
		}
		const before = await placesNow("template-servers", on, session);
		const movedFrom = await ServerTemplateModel.find({
			_id: { $ne: doc._id },
			serverIds: { $in: on },
		})
			.select("name serverIds")
			.session(session)
			.lean<Pick<TemplateDoc, "_id" | "name" | "serverIds">[]>();
		if (movedFrom.length > 0) {
			await ServerTemplateModel.updateMany(
				{ _id: { $in: movedFrom.map((other) => other._id) } },
				{ $pull: { serverIds: { $in: on } } },
				{ session }
			);
		}
		await ServerTemplateModel.updateOne(
			{ _id: doc._id },
			{ $set: { serverIds: wanted } },
			{ session }
		);
		await noteTemplateChange([...on, ...off], session);
		const list = (servers: readonly string[]) =>
			servers.map((server) => named.get(server) ?? server).join(", ");
		const moved = movedFrom.map((other) => {
			const theirs = ids(other.serverIds).filter((s) => on.includes(s));
			return `${list(theirs)} moved off ${other.name}`;
		});
		const changes = [
			on.length > 0 ? `now on ${list(on)}` : "",
			...moved,
			off.length > 0 ? `no longer on ${list(off)}` : "",
		].filter(Boolean);
		await log(
			`server template ${doc.name} (${id}): ${changes.join("; ")}; applies at the next map change`,
			session,
			movedServers("template-servers", id, [
				...on.map((serverId) => ({
					after: id,
					before: before.get(serverId) ?? null,
					serverId,
				})),
				...off.map((serverId) => ({ after: null, before: id, serverId })),
			])
		);
	});
	return getTemplate(id);
}
