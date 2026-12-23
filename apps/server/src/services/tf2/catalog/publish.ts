// Takes a new set of TF2 item data from the job (#1404): unzip, check it
// against the last good data (@hype/contracts/tf2-items/data-check), store
// all of it or none of it. The caller has checked the job's token.

import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { createGunzip, gzip } from "node:zlib";

import {
	TF2_DATA_LIMITS,
	type Tf2DataPublish,
	type Tf2DataPublished,
	tf2DataPublishSchema,
} from "@hype/contracts/tf2-items/data-api";
import {
	checkTf2Data,
	type Tf2DataFiles,
	type Tf2DataKept,
} from "@hype/contracts/tf2-items/data-check";
import {
	TF2_DATA_FILES,
	TF2_PICTURE_PREFIX,
} from "@hype/contracts/tf2-items/data-files";

import { ENV } from "../../../env.server";
import { HttpError } from "../../../lib/errors";
import { logEvent } from "../../../lib/request-log";
import { mediaBucket } from "../../media/storage";
import { tellRefused } from "./alerts";
import { createTf2JsonSource } from "./json-source";
import { publishedTf2Data } from "./published";
import {
	type PackedFile,
	type PublishedVersion,
	readCurrentVersion,
	readVersionFile,
	saveVersion,
} from "./store";

const zip = promisify(gzip);

const tooLarge = () =>
	new HttpError(413, "PAYLOAD_TOO_LARGE", "The unzipped data is too large");

/** Unzips `bytes`, stopping as soon as the result passes `maxBytes`. */
export async function unzipCapped(
	bytes: Uint8Array,
	maxBytes: number
): Promise<Buffer> {
	const stream = createGunzip();
	const chunks: Buffer[] = [];
	let size = 0;
	stream.end(bytes);
	for await (const chunk of stream) {
		size += (chunk as Buffer).byteLength;
		if (size > maxBytes) {
			stream.destroy();
			throw tooLarge();
		}
		chunks.push(chunk as Buffer);
	}
	return Buffer.concat(chunks, size);
}

export type PublishResult = Tf2DataPublished | { refused: string[] };

async function refuse(
	build: number | null,
	refused: string[]
): Promise<PublishResult> {
	await tellRefused(build, refused);
	return { refused };
}

/** The posted body, or why it is none. */
async function readBody(
	bytes: Uint8Array,
	zipped: boolean
): Promise<Tf2DataPublish | string> {
	let text: string;
	try {
		text = zipped
			? (await unzipCapped(bytes, TF2_DATA_LIMITS.jsonBytes)).toString("utf8")
			: Buffer.from(bytes).toString("utf8");
	} catch (error) {
		if (error instanceof HttpError) {
			throw error;
		}
		return "The body is not valid gzip";
	}
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		return "The body is not valid JSON";
	}
	const parsed = tf2DataPublishSchema.safeParse(json);
	return parsed.success
		? parsed.data
		: "The body is not { build, files, force? }";
}

/**
 * What the first publish is held against: the files made by hand, where the
 * server has them (TF2_CATALOG_DIR). A file it lacks is only held to the
 * smallest sizes.
 */
async function handMadeFiles(): Promise<Tf2DataFiles> {
	const dir = ENV.TF2_CATALOG_DIR;
	if (!dir) {
		return {};
	}
	const source = createTf2JsonSource({ dir });
	const files: Record<string, unknown> = {};
	for (const name of TF2_DATA_FILES) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one large file at a time
			files[name] = await source.load(name);
		} catch (error) {
			logEvent(
				"warn",
				{ action: "tf2_data.no_hand_made_file", file: name },
				error
			);
		}
	}
	return files;
}

/** Every file of a stored version. Throws when one cannot be read. */
async function filesOf(version: PublishedVersion): Promise<Tf2DataFiles> {
	const files: Record<string, unknown> = {};
	for (const name of version.files.keys()) {
		// biome-ignore lint/performance/noAwaitInLoops: one large file at a time
		const data = await readVersionFile(version.version, name);
		if (!data) {
			throw new Error(`${name} of the current TF2 item data is not stored`);
		}
		const text = await unzipCapped(data, TF2_DATA_LIMITS.jsonBytes);
		files[name] = JSON.parse(text.toString("utf8"));
	}
	return files;
}

async function lastGood(
	current: PublishedVersion | null
): Promise<{ files: Tf2DataFiles; kept: Tf2DataKept }> {
	return current
		? { files: await filesOf(current), kept: current.kept }
		: { files: await handMadeFiles(), kept: {} };
}

/** Public address of the picture folder; null without a bucket. */
const pictureBase = (): string | null =>
	mediaBucket()?.publicUrl(TF2_PICTURE_PREFIX) ?? null;

async function pack(
	files: Readonly<Record<string, unknown>>,
	counts: Readonly<Record<string, number>>
): Promise<PackedFile[]> {
	const packed: PackedFile[] = [];
	for (const name of TF2_DATA_FILES) {
		const json = JSON.stringify(files[name]);
		packed.push({
			count: counts[name] ?? 0,
			// biome-ignore lint/performance/noAwaitInLoops: one large file at a time
			data: await zip(json),
			name,
			sha256: createHash("sha256").update(json).digest("hex"),
		});
	}
	return packed;
}

const countsOf = (version: PublishedVersion): Record<string, number> =>
	Object.fromEntries(
		[...version.files].map(([name, { count }]) => [name, count])
	);

/** Checks and publishes one posted body. */
export async function publishTf2Data(
	bytes: Uint8Array,
	{ zipped }: { zipped: boolean }
): Promise<PublishResult> {
	const body = await readBody(bytes, zipped);
	if (typeof body === "string") {
		return refuse(null, [body]);
	}
	const { build, files, force = false } = body;
	const current = await readCurrentVersion();
	if (current && !force) {
		if (current.build === build) {
			return { counts: countsOf(current), ok: true, unchanged: true };
		}
		if (current.build > build) {
			return refuse(build, [
				`Build ${build} is older than the published build ${current.build}`,
			]);
		}
	}
	const checked = checkTf2Data({
		files,
		pictureBase: pictureBase(),
		previous: await lastGood(current),
	});
	if (!checked.ok) {
		return refuse(build, checked.refused);
	}
	const { counts, kept } = checked;
	const saved = await saveVersion(
		{ build, files: await pack(checked.files, counts), kept },
		current
	);
	publishedTf2Data().refresh();
	logEvent("info", {
		action: "tf2_data.published",
		build,
		counts,
		kept: Object.values(kept).reduce((sum, ids) => sum + ids.length, 0),
		version: saved.version,
	});
	return { counts, ok: true };
}
