// Saves, moves and removes uploaded plugins (titantf/titan#1749). Every
// change is one transaction with its staff log row, refuses when somebody
// else changed the upload first, and covers only servers the admin may touch.
// Return, retry and put back: ./versions.ts.
import {
	PLUGIN_UPLOAD_MAX_BYTES,
	PLUGIN_UPLOAD_MAX_FILES,
} from "@hype/contracts/plugin-upload-paths";
import {
	PLUGIN_UPLOAD_VERSIONS_KEPT,
	type PluginUploadTargets,
} from "@hype/contracts/staff-plugin-uploads";
import {
	mongoose,
	PluginUploadModel,
	type PluginUploadRow,
	PluginUploadServerModel,
	type PluginUploadSponsorRow,
	type PluginUploadVersionRow,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { badRequest, DomainError, HttpError } from "../../../lib/errors";
import { connectTarget } from "../format";
import type { LogSave } from "../templates/shared";
import { checkUpload } from "./check";
import { inspectUpload, type SentFile } from "./inspect";
import { uploadGone } from "./read";
import { keepFiles } from "./storage";
import { type Ground, loadGround, serversOf } from "./targets";

type Session = mongoose.ClientSession;

export const PLUGIN_UPLOAD_REFUSED = {
	code: "PLUGIN_UPLOAD_REFUSED",
	description:
		"A file is locked, in a wrong place, of a wrong type or not readable; `details` has the full check",
	status: 422,
};
export const PLUGIN_UPLOAD_CHANGED = {
	code: "PLUGIN_UPLOAD_CHANGED",
	description: "Somebody changed this upload after it was read",
	status: 409,
};
export const PLUGIN_UPLOAD_TAKEN = {
	code: "PLUGIN_UPLOAD_TAKEN",
	description: "Another upload has one of these files",
	status: 409,
};

export interface Touched {
	/** Templates or game modes are involved: servers can join those later. */
	serverIds: string[];
	shared: boolean;
}
/** Throws to refuse a change to these servers (staff limited to some). */
export type MayTouch = (touched: Touched) => Promise<void>;

export const uploadChanged = () =>
	new HttpError(
		409,
		PLUGIN_UPLOAD_CHANGED.code,
		"Somebody changed this upload while you had it open. Reload and try again."
	);

const toIds = (list: readonly string[]) =>
	[...new Set(list)].map((id) => new mongoose.Types.ObjectId(id));

export type StoredTargets = Pick<
	PluginUploadRow,
	"packIds" | "serverIds" | "sponsor" | "templateIds"
>;

const NO_TARGETS: StoredTargets = {
	packIds: [],
	serverIds: [],
	templateIds: [],
};

/**
 * Every id must exist: a removed template must not leave a choice that does
 * nothing. One the upload already `had` and that was deleted since falls out;
 * it would otherwise refuse every later save.
 */
export function storedTargets(
	targets: PluginUploadTargets,
	ground: Ground,
	had: StoredTargets
): StoredTargets {
	const keep = (
		ids: readonly string[],
		rows: readonly { _id: unknown }[],
		before: readonly unknown[],
		what: string
	) => {
		const have = new Set(rows.map(({ _id }) => String(_id)));
		const old = new Set(before.map(String));
		if (ids.some((id) => !(have.has(id) || old.has(id)))) {
			throw badRequest(
				`One of these ${what} no longer exists. Reload the page and pick again.`
			);
		}
		return toIds(ids.filter((id) => have.has(id)));
	};
	return {
		packIds: keep(targets.packIds, ground.packs, had.packIds, "game modes"),
		serverIds: keep(
			targets.serverIds,
			ground.servers,
			had.serverIds,
			"servers"
		),
		templateIds: keep(
			targets.templateIds,
			ground.templates,
			had.templateIds,
			"templates"
		),
	};
}

/** The servers a change reaches, with the choice before and after it. */
export function touched(ground: Ground, ...all: StoredTargets[]): Touched {
	return {
		serverIds: [
			...new Set(all.flatMap((targets) => serversOf(targets, ground))),
		],
		shared: all.some(
			({ packIds, templateIds }) => packIds.length + templateIds.length > 0
		),
	};
}

/** The choice in words, for the staff log. */
export function targetsText(targets: StoredTargets, ground: Ground): string {
	const names = (
		ids: readonly mongoose.Types.ObjectId[],
		rows: readonly { _id: unknown; name: string }[]
	) => {
		const wanted = new Set(ids.map(String));
		return rows
			.filter(({ _id }) => wanted.has(String(_id)))
			.map(({ name }) => name);
	};
	const servers = new Set(targets.serverIds.map(String));
	const parts = [
		...names(targets.templateIds, ground.templates).map(
			(name) => `template ${name}`
		),
		...names(targets.packIds, ground.packs).map((name) => `mode ${name}`),
		...ground.servers
			.filter(({ _id }) => servers.has(String(_id)))
			.map((server) => connectTarget(server)),
	];
	return parts.length > 0 ? parts.join(", ") : "no servers";
}

/** The live upload at the revision staff saw, or 404/409. */
export async function uploadAt(
	id: string,
	revision: number,
	session: Session
): Promise<PluginUploadRow> {
	const upload = await PluginUploadModel.findById(id)
		.session(session)
		.lean<PluginUploadRow>();
	if (!upload) {
		throw uploadGone();
	}
	if (upload.revision !== revision) {
		throw uploadChanged();
	}
	return upload;
}

/** Writes the change if nobody else did since `upload` was read. */
export async function changeUpload(
	upload: PluginUploadRow,
	set: Partial<Omit<PluginUploadRow, "_id">>,
	session: Session
): Promise<void> {
	const { matchedCount } = await PluginUploadModel.updateOne(
		{ _id: upload._id, revision: upload.revision },
		{ $inc: { revision: 1 }, $set: set },
		{ session }
	);
	if (matchedCount === 0) {
		throw uploadChanged();
	}
}

export async function takenAs409<T>(save: () => Promise<T>): Promise<T> {
	try {
		return await save();
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			// biome-ignore lint/style/useErrorCause: `cause` is the 5th constructor argument
			throw new DomainError(
				409,
				PLUGIN_UPLOAD_TAKEN.code,
				"Another upload has one of these files. Remove that one first.",
				undefined,
				{ cause: error }
			);
		}
		throw error;
	}
}

const pathsOf = (versions: readonly PluginUploadVersionRow[]) => [
	...new Set(
		versions.flatMap(({ files }) => files.map(({ path }) => path.toLowerCase()))
	),
];

export interface SaveUpload {
	files: readonly SentFile[];
	/** Keep the current version's other files in the new one. */
	keep: boolean;
	/** The upload the page showed; null = a new plugin. */
	seen: { id: string; revision: number } | null;
	/** Only for an approved plugin of a sponsor (../sponsored/plugin-review). */
	sponsor?: PluginUploadSponsorRow | null;
	targets: PluginUploadTargets;
}
/** What else belongs to the save, in its transaction. */
export type WithSave = (
	saved: { id: PluginUploadRow["_id"]; version: number },
	session: Session
) => Promise<void>;

type Checked = Awaited<ReturnType<typeof checkUpload>>;

/** The version to store: the sent files, and those kept from the current one. */
function nextVersion(
	{ ready }: ReturnType<typeof inspectUpload>,
	{ check, existing, kept }: Checked
): PluginUploadVersionRow {
	const versions = existing?.versions ?? [];
	const current = versions.find(({ number }) => number === existing?.current);
	const keptPlugins = (current?.plugins ?? []).filter(({ file }) =>
		kept.some(({ path }) => path === `plugins/${file}`)
	);
	return {
		at: new Date(),
		author: check.author,
		files: [
			...ready.map(({ path, sha256, size }) => ({ path, sha256, size })),
			...kept,
		],
		name: check.name,
		number: Math.max(0, ...versions.map(({ number }) => number)) + 1,
		plugins: [...check.plugins, ...keptPlugins],
		version: check.version,
	};
}

/** Refuses when the page showed another upload, or an older state of it. */
function refuseUnseen(
	existing: Checked["existing"],
	seen: SaveUpload["seen"]
): void {
	const same = existing
		? String(existing._id) === seen?.id && existing.revision === seen.revision
		: seen === null;
	if (!same) {
		throw uploadChanged();
	}
}

/** Saves a new plugin, or the next version of one; returns its id. */
export async function saveUpload(
	{ files, keep, seen, sponsor = null, targets }: SaveUpload,
	log: LogSave,
	mayTouch: MayTouch,
	withSave?: WithSave
): Promise<string> {
	const inspected = inspectUpload(files);
	const first = await checkUpload(inspected, keep, null, sponsor);
	refuseBad(first.check);
	// Before the transaction: files are kept by content, so a save that fails
	// after this leaves nothing half done.
	await keepFiles(inspected.ready);
	return takenAs409(() =>
		withTransaction(async (session) => {
			const { check, existing, kept } = await checkUpload(
				inspected,
				keep,
				session,
				sponsor
			);
			refuseBad(check);
			refuseUnseen(existing, seen);
			const ground = await loadGround();
			const had = existing ?? NO_TARGETS;
			const next = { ...storedTargets(targets, ground, had), sponsor };
			await mayTouch(touched(ground, had, next));
			const version = nextVersion(inspected, { check, existing, kept });
			refuseTooMuch(version.files);
			const versions = [...(existing?.versions ?? []), version].slice(
				-PLUGIN_UPLOAD_VERSIONS_KEPT
			);
			const set = {
				current: version.number,
				name: check.name,
				paths: pathsOf(versions),
				versions,
				...next,
			};
			const where = targetsText(next, ground);
			const label = `${check.name}${version.version ? ` ${version.version}` : ""} (version ${version.number})`;
			await log(
				`uploaded the ${version.plugins.length > 0 ? "plugin" : "files"} ${label}: ${version.files.length} files, for ${where}`,
				session
			);
			const done = async (id: PluginUploadRow["_id"]) => {
				await withSave?.({ id, version: version.number }, session);
				return String(id);
			};
			if (existing) {
				await changeUpload(existing, set, session);
				return await done(existing._id);
			}
			const [created] = await PluginUploadModel.create([set], { session });
			if (!created) {
				throw new Error("Plugin upload: nothing was stored");
			}
			return await done(created._id);
		})
	);
}

function refuseBad(check: Checked["check"]) {
	if (check.ok) {
		return;
	}
	const file = check.files.find(({ problem }) => problem);
	throw new HttpError(
		422,
		PLUGIN_UPLOAD_REFUSED.code,
		check.problems[0] ?? `${file?.name}: ${file?.problem}`,
		check
	);
}

function refuseTooMuch(files: PluginUploadVersionRow["files"]) {
	const total = files.reduce((sum, { size }) => sum + size, 0);
	if (
		files.length > PLUGIN_UPLOAD_MAX_FILES ||
		total > PLUGIN_UPLOAD_MAX_BYTES
	) {
		throw badRequest(
			"With the files it keeps from the last version this upload is too big. Leave those out, or upload fewer files."
		);
	}
}

/** Changes where an upload goes. */
export async function setTargets(
	id: string,
	{ revision, targets }: { revision: number; targets: PluginUploadTargets },
	log: LogSave,
	mayTouch: MayTouch
): Promise<void> {
	await withTransaction(async (session) => {
		const upload = await uploadAt(id, revision, session);
		if (!upload.live) {
			throw badRequest("This plugin was removed. Put it back first.");
		}
		if (upload.sponsor) {
			throw badRequest(
				"The sponsor of a server uploaded this plugin. It stays on that server only."
			);
		}
		const ground = await loadGround();
		const next = storedTargets(targets, ground, upload);
		await mayTouch(touched(ground, upload, next));
		await changeUpload(upload, next, session);
		await log(
			`set where the uploaded plugin ${upload.name} runs: ${targetsText(next, ground)} (was ${targetsText(upload, ground)})`,
			session
		);
	});
}

/** Lets servers try a version again that failed there. */
export const forgetFailures = (
	filter: Pick<PluginUploadRow, "_id"> & { serverId?: PluginUploadRow["_id"] },
	version: number,
	session: Session
) =>
	PluginUploadServerModel.updateMany(
		{
			uploadId: filter._id,
			...(filter.serverId ? { serverId: filter.serverId } : {}),
		},
		{ $pull: { failed: { number: version } } },
		{ session }
	);
