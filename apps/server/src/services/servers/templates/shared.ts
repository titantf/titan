// What the server template routines share (titantf/titan#690): errors, how a
// template is shown and stored, and the checks of a save. The routines:
// ../templates.ts.
import { cleanPlugin, packsClash } from "@hype/contracts/staff-server-configs";
import {
	type ServerTemplate,
	type ServerTemplateSummary,
	TEMPLATE_VERSIONS_KEPT,
	type TemplateContent,
	templateProblem,
} from "@hype/contracts/staff-server-templates";
import {
	GameServerModel,
	MapPoolModel,
	type mongoose,
	ServerConfigModel,
	ServerTemplateVersionModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import {
	badRequest,
	DomainError,
	HttpError,
	notFound,
} from "../../../lib/errors";
import type { LogTarget } from "../../admin/logs";
import { connectTarget } from "../format";
import type { TemplateDoc } from "./lookup";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export const TEMPLATE_NAME_TAKEN = {
	code: "TEMPLATE_NAME_TAKEN",
	description: "Another template has this name (case is ignored)",
	status: 409,
};
export const TEMPLATE_CHANGED = {
	code: "TEMPLATE_CHANGED",
	description: "Somebody saved this template after `revision` was read",
	status: 409,
};
/** The same code: the page loads the template again for both. */
export const TEMPLATE_SERVERS_CHANGED = {
	code: TEMPLATE_CHANGED.code,
	description: "Other servers are on this template than those in `was`",
	status: 409,
};
export const TEMPLATE_IN_USE = {
	code: "TEMPLATE_IN_USE",
	description: "A server is still on this template",
	status: 409,
};
export const TEMPLATE_PACKS_CLASH = {
	code: "TEMPLATE_PACKS_CLASH",
	description: "Two game modes of the template are for the same maps",
	status: 409,
};

/** Runs in the transaction of a save: the staff log row belongs to it. */
export type LogSave = (
	text: string,
	session: Session,
	/** What it changed, for the undo of the staff log. */
	on?: LogTarget
) => Promise<unknown>;
/** Throws to refuse a change to these servers (staff limited to some). */
export type MayChange = (serverIds: string[]) => Promise<void>;

export const iso = (date: Date | null | undefined) =>
	date?.toISOString() ?? null;
export const templateGone = () => notFound("Server template not found");
export const ids = (list: readonly Id[]) => list.map(String);

export const contentOf = (doc: TemplateDoc): TemplateContent => ({
	description: doc.description,
	name: doc.name,
	packIds: ids(doc.packIds),
	plugins: doc.plugins.map(({ name, on }) => ({ name, on })),
	poolId: doc.poolId ? String(doc.poolId) : null,
	settings: doc.settings.map(({ name, value }) => ({ name, value })),
});

/** What staff sent, as it is stored: trimmed, plugin names without `.smx`. */
export const cleanContent = (content: TemplateContent): TemplateContent => ({
	description: content.description.trim(),
	name: content.name.trim(),
	packIds: content.packIds,
	plugins: content.plugins.map(({ name, on }) => ({
		name: cleanPlugin(name),
		on,
	})),
	poolId: content.poolId || null,
	settings: content.settings.map(({ name, value }) => ({
		name: name.trim(),
		value,
	})),
});

/** How the staff log names each server, by id. */
export async function connectTargets(): Promise<Map<string, string>> {
	const servers = await GameServerModel.find().select("address alias").lean();
	return new Map(servers.map((s) => [String(s._id), connectTarget(s)]));
}

export const toSummary = (doc: TemplateDoc): ServerTemplateSummary => ({
	description: doc.description,
	id: String(doc._id),
	name: doc.name,
	packIds: ids(doc.packIds),
	pluginCount: doc.plugins.length,
	poolId: doc.poolId ? String(doc.poolId) : null,
	revision: doc.revision,
	serverIds: ids(doc.serverIds),
	settingCount: doc.settings.length,
	sponsorPick: doc.sponsorPick ?? false,
	updatedAt: iso(doc.updatedAt),
});

export const toTemplate = (doc: TemplateDoc): ServerTemplate => ({
	...toSummary(doc),
	plugins: contentOf(doc).plugins,
	settings: contentOf(doc).settings,
});

/**
 * The content as stored, or 400/409 in words staff can act on: the pool and
 * the game modes must exist, and two must not be for the same maps.
 */
export async function checked(
	content: TemplateContent,
	session: Session
): Promise<{ packNames: Map<string, string>; poolName: string }> {
	const problem = templateProblem(content);
	if (problem) {
		throw badRequest(problem);
	}
	const pool = content.poolId
		? await MapPoolModel.findById(content.poolId)
				.select("name")
				.session(session)
				.lean()
		: null;
	if (content.poolId && !pool) {
		throw badRequest("This map pool no longer exists");
	}
	const used = { _id: { $in: content.packIds }, kind: "pack" as const };
	// Written before they are read: a game mode saved at the same time for the
	// same maps, or deleted, makes one of the two saves run again.
	await ServerConfigModel.updateMany(
		used,
		{ $inc: { packChecks: 1 } },
		{ session, timestamps: false }
	);
	const packs = await ServerConfigModel.find(used)
		.select("matches name")
		.session(session)
		.lean();
	if (packs.length !== content.packIds.length) {
		throw badRequest("One of these game modes no longer exists");
	}
	for (const [i, a] of packs.entries()) {
		for (const b of packs.slice(i + 1)) {
			const match = packsClash(a, b);
			if (match) {
				throw new HttpError(
					409,
					TEMPLATE_PACKS_CLASH.code,
					`${a.name} and ${b.name} are both for ${match}. Keep one of them.`
				);
			}
		}
	}
	return {
		packNames: new Map(packs.map((pack) => [String(pack._id), pack.name])),
		poolName: pool?.name ?? "",
	};
}

export async function nameTakenAs409<T>(name: string, save: () => Promise<T>) {
	try {
		return await save();
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			// biome-ignore lint/style/useErrorCause: `cause` is the 5th constructor argument
			throw new DomainError(
				409,
				TEMPLATE_NAME_TAKEN.code,
				`There is already a template named ${name}`,
				undefined,
				{ cause: error }
			);
		}
		throw error;
	}
}

/** Store the saved state as a version; drop the oldest over the limit. */
export async function keepVersion(
	doc: TemplateDoc,
	change: string,
	session: Session
) {
	await ServerTemplateVersionModel.create(
		[
			{
				...contentOf(doc),
				change: change.slice(0, 500),
				revision: doc.revision,
				templateId: doc._id,
			},
		],
		{ session }
	);
	await ServerTemplateVersionModel.deleteMany(
		{
			revision: { $lte: doc.revision - TEMPLATE_VERSIONS_KEPT },
			templateId: doc._id,
		},
		{ session }
	);
}
