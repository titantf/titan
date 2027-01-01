// Plugins the owner and co-admins of a sponsored server upload
// (titantf/titan#672). The files are checked as those of staff are
// (../plugin-uploads/inspect), with the source next to each .smx, and wait in
// a private bucket until staff decide (./plugin-review). Every routine takes
// the caller's rights from ./access, so it only ever touches uploads of that
// one server and that owner.
import {
	planSponsoredPlugin,
	SPONSORED_PLUGINS_OPEN_MAX,
	type SponsoredPlugin,
	type SponsoredPluginFileKind,
	type SponsoredPluginList,
	type SponsoredPluginRollout,
} from "@hype/contracts/sponsored-plugin-uploads";
import {
	PluginUploadModel,
	type PluginUploadRow,
	PluginUploadServerModel,
	type PluginUploadServerRow,
	ServerPluginsModel,
	SponsoredPluginUploadModel,
	type SponsoredPluginUploadRow,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { notFound } from "../../../lib/errors";
import type { StaffActor } from "../../admin/logs";
import { alertStaff, DISCORD_COLORS } from "../../support/discord";
import { staffPlace } from "../format";
import { checkUpload, sameSponsor } from "../plugin-uploads/check";
import {
	type Inspected,
	inspectUpload,
	type SentFile,
} from "../plugin-uploads/inspect";
import { showStanding } from "../plugin-uploads/judge";
import { versionOf } from "../plugin-uploads/read";
import { sha256Of } from "../plugin-uploads/storage";
import {
	type Ground,
	loadGround,
	modeOn,
	offOn,
	type ReportDoc,
} from "../plugin-uploads/targets";
import { changeUpload } from "../plugin-uploads/write";
import type { SponsoredAccess } from "./access";
import type { SponsorLog } from "./changes";
import {
	dropPluginFiles,
	holdSponsor,
	newPluginId,
	plain,
	pluginRefusal,
	putPluginFiles,
	SPONSORED_PLUGIN_DECIDED,
	SPONSORED_PLUGIN_NOT_IN_USE,
	SPONSORED_PLUGIN_REFUSED,
	SPONSORED_PLUGIN_TAKEN,
	SPONSORED_PLUGINS_FULL,
	sourceText,
} from "./plugin-shared";

const SHOWN = 20;
/** Characters that show code in another order than the compiler reads it. */
const TURNED_RE = /[\u202A-\u202E\u2066-\u2069]/;

const refused = (text: string) => pluginRefusal(SPONSORED_PLUGIN_REFUSED, text);

/** The uploads of this server by this owner and their co-admins. */
const ofServer = ({ ownerId, server }: SponsoredAccess) => ({
	ownerId,
	serverId: server._id,
});

/** How an approved plugin does on the server. */
function rolloutOf(
	row: SponsoredPluginUploadRow,
	upload: PluginUploadRow | undefined,
	standing: PluginUploadServerRow | null,
	ground: Ground
): { message: string; rollout: SponsoredPluginRollout } {
	const serverId = String(row.serverId);
	const mode = upload?.live ? modeOn(upload, serverId, ground) : null;
	if (!(upload && mode)) {
		return { message: "", rollout: "removed" };
	}
	if (upload.current !== row.pluginUploadVersion) {
		return { message: "", rollout: "replaced" };
	}
	const off = offOn(ground, serverId);
	const { state } = showStanding({
		mode,
		off: (versionOf(upload, upload.current)?.plugins ?? []).some(({ file }) =>
			off.has(file.toLowerCase())
		),
		standing,
		upload,
	});
	// Only what SourceMod said about the plugin: an error of the host itself is
	// for staff.
	const failure = standing?.failed.find(
		({ number }) => number === upload.current
	);
	return {
		message: state === "failed" ? (failure?.message ?? "") : "",
		rollout: state === "removing" ? "removed" : state,
	};
}

const toView = (
	row: SponsoredPluginUploadRow,
	how: ReturnType<typeof rolloutOf> | null
): SponsoredPlugin => ({
	createdAt: row.createdAt.toISOString(),
	decidedAt: row.decidedAt?.toISOString() ?? null,
	files: row.files.map(({ kind, name, path, size }) => ({
		kind,
		name,
		path,
		size,
	})),
	id: String(row._id),
	message: how?.message ?? "",
	name: row.name,
	reason: row.reason,
	rollout: how?.rollout ?? null,
	state: row.state,
	uploadedBy: row.uploader.name,
	version: row.version,
});

/**
 * GET /sponsored/:id/plugins: the newest uploads, and every older one the
 * server still uses, so its owner can always remove it.
 */
export async function sponsoredPlugins(
	access: SponsoredAccess
): Promise<SponsoredPluginList> {
	const [newest, approved] = await Promise.all([
		SponsoredPluginUploadModel.find(ofServer(access))
			.sort({ createdAt: -1 })
			.limit(SHOWN)
			.lean<SponsoredPluginUploadRow[]>(),
		SponsoredPluginUploadModel.find({ ...ofServer(access), state: "approved" })
			.sort({ createdAt: -1 })
			.lean<SponsoredPluginUploadRow[]>(),
	]);
	const shown = new Set(newest.map(({ _id }) => String(_id)));
	const rows = [
		...newest,
		...approved.filter(({ _id }) => !shown.has(String(_id))),
	];
	const ids = rows.flatMap(({ pluginUploadId }) => pluginUploadId ?? []);
	if (ids.length === 0) {
		return { items: rows.map((row) => toView(row, null)) };
	}
	const serverId = access.server._id;
	const [uploads, standings, ground] = await Promise.all([
		PluginUploadModel.find({ _id: { $in: ids } }).lean<PluginUploadRow[]>(),
		PluginUploadServerModel.find({ serverId, uploadId: { $in: ids } }).lean<
			PluginUploadServerRow[]
		>(),
		loadGround(serverId),
	]);
	const docOf = new Map(uploads.map((doc) => [String(doc._id), doc]));
	const standingOf = new Map(
		standings.map((doc) => [String(doc.uploadId), doc])
	);
	const items = rows.map((row) => {
		const id = String(row.pluginUploadId);
		return toView(
			row,
			row.state === "approved"
				? rolloutOf(row, docOf.get(id), standingOf.get(id) ?? null, ground)
				: null
		);
	});
	return {
		items: items.filter(
			({ id, rollout }) =>
				shown.has(id) || !(rollout === "removed" || rollout === "replaced")
		),
	};
}

interface Read {
	inspected: Inspected;
	/** With the source, in the order they were sent. */
	sent: (SentFile & { kind: SponsoredPluginFileKind; sha256: string })[];
}

/** Refuses files that can never go to a server, or without their source. */
function readFiles(files: readonly SentFile[]): Read {
	const plan = planSponsoredPlugin(
		files.map(({ bytes, name }) => ({ name, size: bytes.byteLength }))
	);
	if (plan.problem) {
		throw refused(plan.problem);
	}
	const kinds = new Map(plan.files.map(({ kind, name }) => [name, kind]));
	const sent = files.flatMap((file) => {
		const kind = kinds.get(file.name);
		return kind ? [{ ...file, kind, sha256: sha256Of(file.bytes) }] : [];
	});
	for (const { bytes, kind, name } of sent) {
		const text = kind === "source" ? sourceText(bytes) : "";
		if (text === null) {
			throw refused(`${name} is not a text file. Save it as UTF-8 text`);
		}
		if (TURNED_RE.test(text)) {
			throw refused(
				`${name} has hidden characters that change how its text is shown. Remove them`
			);
		}
	}
	const inspected = inspectUpload(sent.filter(({ kind }) => kind !== "source"));
	const bad = inspected.files.find((file) => file.problem);
	const problem =
		inspected.problems[0] ?? (bad ? `${bad.name}: ${bad.problem}` : null);
	if (problem) {
		throw refused(problem);
	}
	return { inspected, sent };
}

/** Refuses files another live upload has; says nothing about whose it is. */
async function assertFilesFree(
	inspected: Inspected,
	access: SponsoredAccess
): Promise<string[]> {
	const paths = inspected.ready.map(({ path }) => path.toLowerCase());
	const sponsor = { ownerId: access.ownerId, serverId: access.server._id };
	const others = await PluginUploadModel.find({
		live: true,
		paths: { $in: paths },
	}).lean<PluginUploadRow[]>();
	const foreign = others.find((other) => !sameSponsor(other.sponsor, sponsor));
	if (foreign) {
		const at = paths.findIndex((path) => foreign.paths.includes(path));
		throw pluginRefusal(
			SPONSORED_PLUGIN_TAKEN,
			`${inspected.ready[at]?.path} is used by another plugin on our servers already. Open a support ticket if you need it.`
		);
	}
	const { check } = await checkUpload(inspected, false, null, sponsor);
	const [problem] = check.problems;
	if (problem) {
		throw pluginRefusal(SPONSORED_PLUGIN_TAKEN, problem);
	}
	return check.missing.map(({ text }) => text);
}

/** What staff should know: plugins of the server this one would replace. */
async function replacedHere(
	inspected: Inspected,
	access: SponsoredAccess
): Promise<string[]> {
	const report = await ServerPluginsModel.findOne({
		serverId: access.server._id,
	})
		.select("plugins")
		.lean<Pick<ReportDoc, "plugins"> | null>();
	const running = new Set(
		(report?.plugins ?? []).map(({ file }) =>
			file.slice(file.lastIndexOf("/") + 1).toLowerCase()
		)
	);
	return inspected.plugins
		.filter(({ file }) => running.has(file.toLowerCase()))
		.map(
			({ file }) =>
				`${file} is on this server already. This plugin takes its place; the old file comes back when it is removed.`
		);
}

async function uploadOf(
	access: SponsoredAccess,
	uploadId: string
): Promise<SponsoredPluginUploadRow> {
	const row = await SponsoredPluginUploadModel.findOne({
		...ofServer(access),
		_id: uploadId,
	}).lean<SponsoredPluginUploadRow>();
	if (!row) {
		throw notFound("This plugin is no longer in the list");
	}
	return row;
}

/** POST /sponsored/plugin-upload: checked, stored, and staff are told. */
export async function createSponsoredPlugin(
	access: SponsoredAccess,
	files: readonly SentFile[],
	uploader: StaffActor,
	log: SponsorLog
): Promise<SponsoredPlugin> {
	const { inspected, sent } = readFiles(files);
	const [missing, replaced] = await Promise.all([
		assertFilesFree(inspected, access),
		replacedHere(inspected, access),
	]);
	const plugins = inspected.plugins.map((plugin) => ({
		author: plain(plugin.author),
		description: plain(plugin.description).slice(0, 400),
		file: plugin.file,
		name: plain(plugin.name),
		version: plain(plugin.version),
	}));
	const [first] = plugins;
	const name = first?.name || first?.file || "";
	const pathOf = new Map(
		inspected.files.map((file) => [file.name, file.path] as const)
	);
	const _id = newPluginId();
	const id = String(_id);
	// Before the row: a plugin in the list always has its files.
	try {
		await putPluginFiles(id, sent);
		await withTransaction(async (session) => {
			// Two uploads at the same moment cannot both be the last one allowed,
			// and a sponsor that just ended gets none.
			const held = await holdSponsor(
				{ ownerId: access.ownerId, serverId: access.server._id },
				session
			);
			if (!held) {
				throw notFound("Server not found");
			}
			const open = await SponsoredPluginUploadModel.countDocuments({
				...ofServer(access),
				state: "waiting",
			}).session(session);
			if (open >= SPONSORED_PLUGINS_OPEN_MAX) {
				throw pluginRefusal(
					SPONSORED_PLUGINS_FULL,
					`${SPONSORED_PLUGINS_OPEN_MAX} plugins of this server wait for staff already. Wait for an answer, or withdraw one.`
				);
			}
			await SponsoredPluginUploadModel.create(
				[
					{
						_id,
						author: first?.author ?? "",
						files: sent.map((file) => ({
							kind: file.kind,
							name: file.name,
							path: pathOf.get(file.name) ?? null,
							sha256: file.sha256,
							size: file.bytes.byteLength,
						})),
						name,
						ownerId: access.ownerId,
						plugins,
						serverId: access.server._id,
						uploader: {
							id: String(uploader.id),
							name: uploader.name,
							role: access.role,
							steamId: uploader.steamId ?? "",
						},
						version: first?.version ?? "",
						warnings: [...replaced, ...missing],
					},
				],
				{ session }
			);
			await log(
				`uploaded the plugin ${name} for staff to check (${plugins.map(({ file }) => file).join(", ")})`,
				session
			);
		});
	} catch (error) {
		await dropPluginFiles(id, sent).catch(() => null);
		throw error;
	}
	alertStaff({
		color: DISCORD_COLORS.created,
		path: "/admin/servers/plugins/uploads",
		title: `Plugin to check for the sponsored server ${staffPlace(access.server).name}`,
	});
	return toView(await uploadOf(access, id), null);
}

/** DELETE /sponsored/:id/plugins/:uploadId: until staff decided. */
export async function withdrawSponsoredPlugin(
	access: SponsoredAccess,
	uploadId: string,
	log: SponsorLog
): Promise<void> {
	const row = await uploadOf(access, uploadId);
	const decided = () =>
		pluginRefusal(
			SPONSORED_PLUGIN_DECIDED,
			"Staff have decided on this plugin already."
		);
	if (row.state !== "waiting") {
		throw decided();
	}
	await withTransaction(async (session) => {
		const { deletedCount } = await SponsoredPluginUploadModel.deleteOne(
			{ _id: row._id, state: "waiting" },
			{ session }
		);
		if (deletedCount > 0) {
			await log(`withdrew the uploaded plugin ${row.name}`, session);
			return;
		}
		// Withdrawn twice is withdrawn; decided a moment ago is not.
		if (
			await SponsoredPluginUploadModel.exists({ _id: row._id }).session(session)
		) {
			throw decided();
		}
	});
	await dropPluginFiles(uploadId, row.files).catch(() => null);
}

/**
 * POST /sponsored/:id/plugins/:uploadId/remove: an approved plugin leaves the
 * server, as when staff remove it. Its versions stay, so staff can put it back.
 */
export async function removeSponsoredPlugin(
	access: SponsoredAccess,
	uploadId: string,
	log: SponsorLog
): Promise<void> {
	const { name, pluginUploadId, pluginUploadVersion } = await uploadOf(
		access,
		uploadId
	);
	// Only an approved plugin has one.
	if (!pluginUploadId) {
		throw pluginRefusal(
			SPONSORED_PLUGIN_NOT_IN_USE,
			"This plugin is not on your server."
		);
	}
	const sponsor = { ownerId: access.ownerId, serverId: access.server._id };
	await withTransaction(async (session) => {
		if (!(await holdSponsor(sponsor, session))) {
			throw notFound("Server not found");
		}
		const upload = await PluginUploadModel.findOne({
			_id: pluginUploadId,
			"sponsor.ownerId": sponsor.ownerId,
			"sponsor.serverId": sponsor.serverId,
		})
			.session(session)
			.lean<PluginUploadRow>();
		// Removed twice, or by staff before, is removed.
		if (!upload?.live) {
			return;
		}
		if (upload.current !== pluginUploadVersion) {
			throw pluginRefusal(
				SPONSORED_PLUGIN_NOT_IN_USE,
				"Your server uses another version of this plugin. Remove that one."
			);
		}
		await changeUpload(upload, { live: false }, session);
		await log(`removed the plugin ${name} from the server`, session);
	});
}
