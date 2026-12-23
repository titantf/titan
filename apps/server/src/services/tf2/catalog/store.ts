// The published TF2 item data in the database (#1404): one zipped document
// per file and version, and one document that says which version is current.

import { randomUUID } from "node:crypto";

import { Tf2DataFileModel, Tf2DataStateModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { conflict } from "../../../lib/errors";

const CURRENT = "current";
/**
 * Versions whose files stay stored. A replica goes on with the version
 * before for up to a minute after a publish (published.ts), so never one.
 */
const STORED_VERSIONS = 3;

export interface PublishedFile {
	count: number;
	name: string;
	/** Of the JSON, before zipping. */
	sha256: string;
}

export interface PublishedVersion {
	build: number;
	files: ReadonlyMap<string, PublishedFile>;
	/** Ids gone from the game, still served, by list. */
	kept: Record<string, string[]>;
	publishedAt: Date;
	version: string;
	versions: readonly string[];
}

/** One file ready to be stored. */
export interface PackedFile extends PublishedFile {
	/** The JSON, gzipped. */
	data: Buffer;
}

export interface NewVersion {
	build: number;
	files: readonly PackedFile[];
	kept: Readonly<Record<string, readonly string[]>>;
}

/** The `current` document as it is stored. */
interface StateRow {
	build: number;
	files: PublishedFile[];
	kept: { ids: string[]; list: string }[];
	publishedAt: Date;
	version: string;
	versions: string[];
}

const fileId = (version: string, name: string) => `${version}/${name}`;

function toVersion(state: StateRow): PublishedVersion {
	return {
		build: state.build,
		files: new Map(
			state.files.map(({ count, name, sha256 }) => [
				name,
				{ count, name, sha256 },
			])
		),
		kept: Object.fromEntries(
			state.kept.map(({ ids, list }) => [list, [...ids]])
		),
		publishedAt: state.publishedAt,
		version: state.version,
		versions: [...state.versions],
	};
}

/** The current version; null before the first publish. */
export async function readCurrentVersion(): Promise<PublishedVersion | null> {
	const state = await Tf2DataStateModel.findById(CURRENT).lean<StateRow>();
	return state ? toVersion(state) : null;
}

/** A lean Buffer field comes back as a BSON Binary. */
function asBuffer(value: unknown): Buffer {
	if (Buffer.isBuffer(value)) {
		return value;
	}
	const binary = value as { buffer?: Uint8Array };
	return Buffer.from(binary.buffer ?? new Uint8Array());
}

/** One stored file, still zipped; null when it is not stored any more. */
export async function readVersionFile(
	version: string,
	name: string
): Promise<Buffer | null> {
	const row = await Tf2DataFileModel.findById(fileId(version, name)).lean();
	return row ? asBuffer(row.data) : null;
}

/**
 * Stores all files and makes them the current version, or changes nothing.
 * `replaces` is the version the new data was checked against: 409 when
 * another publish came first.
 */
export async function saveVersion(
	next: NewVersion,
	replaces: PublishedVersion | null
): Promise<PublishedVersion> {
	const version = randomUUID();
	const all = [version, ...(replaces?.versions ?? [])];
	const versions = all.slice(0, STORED_VERSIONS);
	const dropped = all.slice(STORED_VERSIONS);
	const state: StateRow = {
		build: next.build,
		files: next.files.map(({ count, name, sha256 }) => ({
			count,
			name,
			sha256,
		})),
		kept: Object.entries(next.kept).map(([list, ids]) => ({
			ids: [...ids],
			list,
		})),
		publishedAt: new Date(),
		version,
		versions,
	};
	const overtaken = () =>
		conflict("Another publish came first. Send the data again.");
	try {
		await withTransaction(async (session) => {
			await Tf2DataFileModel.insertMany(
				next.files.map(({ data, name }) => ({
					_id: fileId(version, name),
					data,
				})),
				{ session }
			);
			if (replaces) {
				const moved = await Tf2DataStateModel.updateOne(
					{ _id: CURRENT, version: replaces.version },
					{ $set: state },
					{ session }
				);
				if (moved.matchedCount !== 1) {
					throw overtaken();
				}
			} else {
				await Tf2DataStateModel.create([{ _id: CURRENT, ...state }], {
					session,
				});
			}
			if (dropped.length > 0) {
				await Tf2DataFileModel.deleteMany(
					{
						_id: {
							$in: dropped.flatMap((old) =>
								next.files.map(({ name }) => fileId(old, name))
							),
						},
					},
					{ session }
				);
			}
		});
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			throw overtaken();
		}
		throw error;
	}
	return toVersion(state);
}
