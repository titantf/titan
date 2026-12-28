// What the parts of a sponsor's plugin upload share (titantf/titan#672): the
// refusals and the private files. The owner's side: ./plugin-uploads; the
// answer of staff: ./plugin-review; the end of a sponsorship: ./plugin-retire.
import {
	mongoose,
	type SponsoredPluginUploadRow,
	SponsoredServerModel,
} from "@hype/db";

import { HttpError } from "../../../lib/errors";
import { gridFsStorage } from "../../../lib/upload-storage";
import { sha256Of } from "../plugin-uploads/storage";

export const SPONSORED_PLUGINS_FULL = {
	code: "SPONSORED_PLUGINS_FULL",
	description: "As many plugins of this server as allowed wait for staff",
	status: 409,
} as const;
export const SPONSORED_PLUGIN_REFUSED = {
	code: "SPONSORED_PLUGIN_REFUSED",
	description:
		"The source is missing, or a file is locked, of a wrong type or not readable",
	status: 422,
} as const;
export const SPONSORED_PLUGIN_TAKEN = {
	code: "SPONSORED_PLUGIN_TAKEN",
	description: "Another uploaded plugin has one of these files",
	status: 409,
} as const;
export const SPONSORED_PLUGIN_DECIDED = {
	code: "SPONSORED_PLUGIN_DECIDED",
	description: "Staff have decided on this plugin already",
	status: 409,
} as const;

export const SPONSORED_PLUGIN_NOT_IN_USE = {
	code: "SPONSORED_PLUGIN_NOT_IN_USE",
	description: "The server does not use this version of the plugin",
	status: 409,
} as const;

/** The type of every notification about a sponsor's plugin. */
export const SPONSORED_PLUGIN_NOTICE = "servers.sponsored-plugin";

export const pluginRefusal = (
	{ code, status }: { code: string; status: 409 | 422 },
	text: string
) => new HttpError(status, code, text);

/** In the staff log, the changes of a server's sponsor share this target. */
export const targetOf = (serverId: string) => ({
	target: `sponsored:${serverId}`,
});

const HIDDEN_RE = /[\p{Cc}\p{Cf}\u2028\u2029]+/gu;

/** What a plugin says about itself, on one line and without hidden characters. */
export const plain = (text: string): string =>
	text.replace(HIDDEN_RE, " ").trim();

const utf8 = new TextDecoder("utf-8", { fatal: true });

/** The text of a source file; null when it is not plain UTF-8 text. */
export function sourceText(bytes: Uint8Array): string | null {
	try {
		const text = utf8.decode(bytes);
		return text.includes("\0") ? null : text;
	} catch {
		return null;
	}
}

/**
 * A write on the sponsor's row, in the transaction of the change: it only goes
 * on while this owner has the server, and two at once cannot both pass.
 */
export async function holdSponsor(
	{
		ownerId,
		serverId,
	}: { ownerId: mongoose.Types.ObjectId; serverId: mongoose.Types.ObjectId },
	session: mongoose.ClientSession
): Promise<boolean> {
	const { matchedCount } = await SponsoredServerModel.updateOne(
		{ active: true, gameServerId: serverId, userId: ownerId },
		{ $set: { updatedAt: new Date() } },
		{ session }
	);
	return matchedCount > 0;
}

type StoredFile = SponsoredPluginUploadRow["files"][number];

// Private: only the routes of staff read it. An approved plugin's files are
// copied from here to the ones the servers download.
const store = gridFsStorage("sponsored_plugin_files");
const keyOf = (id: string, sha256: string) => `${id}/${sha256}`;

export async function putPluginFiles(
	id: string,
	files: readonly { bytes: Uint8Array; sha256: string }[]
): Promise<void> {
	for (const { bytes, sha256 } of files) {
		// biome-ignore lint/performance/noAwaitInLoops: one small file at a time keeps memory flat
		await store.put(keyOf(id, sha256), bytes, {
			contentType: "application/octet-stream",
		});
	}
}

/** The bytes of a stored file, only when they are still those that were checked. */
export async function readPluginFile(
	id: string,
	{ name, sha256 }: Pick<StoredFile, "name" | "sha256">
): Promise<Uint8Array<ArrayBuffer>> {
	const bytes = await store.get(keyOf(id, sha256));
	if (!bytes || sha256Of(bytes) !== sha256) {
		throw new Error(`Sponsored plugin ${id}: ${name} is not stored as checked`);
	}
	return bytes;
}

/** Safe to run again. Without its row nobody can read a file that stays. */
export async function dropPluginFiles(
	id: string,
	files: readonly { sha256: string }[]
): Promise<void> {
	const keys = new Set(files.map(({ sha256 }) => keyOf(id, sha256)));
	await Promise.all([...keys].map((key) => store.delete(key)));
}

export const newPluginId = () => new mongoose.Types.ObjectId();
