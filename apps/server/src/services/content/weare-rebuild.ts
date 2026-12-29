// Keeps the published We Are Titan pack the same as the wall: new pictures go
// in, ones staff took off go out (#1798). The jobs/weare-pack.ts job runs it
// daily and right after a picture is taken off. Only new pictures are
// downloaded; the hashes of the others are in the published pack. All or
// nothing: when a download fails the pack stays as it is and the next run
// tries again.
//
// The first pack, and one that lost many pictures at once, is made by hand
// (scripts/build-weare-pack.ts).
import { ContentPackModel, GalleryImageModel } from "@hype/db";

import { type DownloadHash, downloadHash, mapPool } from "./download-hash";
import { publishPack } from "./store";
import {
	type HashCache,
	sortPictures,
	uniquePictures,
	WEARE_PACK,
	WEARE_SET,
	type WearePicture,
	weareOriginalUrl,
	wearePackFiles,
	wearePackInput,
	wearePackPath,
} from "./weare-pack";

/** The job that runs this (jobs/weare-pack.ts). */
export const WEARE_PACK_JOB = "weare-pack";

const DOWNLOADS_AT_ONCE = 4;
/** `2019/2019-05-04 <key>.jpg`: the picture's key is in the file name. */
const PATH_KEY_RE = /([0-9a-f]{12})\.[a-z0-9]+$/;
/** More pictures than this gone at once looks like a mistake on the wall. */
const GONE_MAX = 25;
const GONE_MAX_SHARE = 0.05;

export type WeareRebuild =
	/** There is no published pack, or it changed during this run. */
	| { state: "skipped" }
	| { pictures: number; state: "same" }
	/** Too many pictures are gone from the wall: staff have to look. */
	| { gone: number; pictures: number; state: "held" }
	/** Pictures (keys) that could not be read. Nothing was published. */
	| { failed: string[]; state: "failed" }
	| {
			added: number;
			gone: number;
			pictures: number;
			state: "published";
			version: string;
	  };

/**
 * Every shown picture of the wall, in the pack's order. Videos stay out: the
 * key of one is not of its still, so the check below would always fail.
 */
async function wallPictures(): Promise<WearePicture[]> {
	const rows = await GalleryImageModel.find({
		hidden: false,
		set: WEARE_SET,
		video: null,
	})
		.select("ext key name takenAt")
		.lean();
	return sortPictures(
		uniquePictures(
			rows.map((row) => ({
				ext: row.ext ?? "jpg",
				key: row.key,
				name: row.name,
				takenAt: row.takenAt,
			}))
		)
	);
}

const samePaths = (
	pictures: readonly WearePicture[],
	files: readonly { path: string }[]
): boolean => {
	const paths = new Set(files.map((file) => file.path));
	return (
		pictures.length === paths.size &&
		pictures.every((picture) => paths.has(wearePackPath(picture)))
	);
};

export interface WeareRebuildOptions {
	/** Reads a file and hashes it (tests pass their own). */
	hash?: (url: string) => Promise<DownloadHash>;
	signal?: AbortSignal;
}

/** Publishes the pack again when the wall has other pictures than it. */
export async function rebuildWearePack({
	hash = downloadHash,
	signal,
}: WeareRebuildOptions = {}): Promise<WeareRebuild> {
	const pack = await ContentPackModel.findOne({
		key: WEARE_PACK.key,
		published: true,
	})
		.select("files treeHash")
		.lean();
	if (!pack) {
		return { state: "skipped" };
	}
	const pictures = await wallPictures();
	if (samePaths(pictures, pack.files)) {
		return { pictures: pictures.length, state: "same" };
	}

	const hashes: HashCache = {};
	for (const { path, sha256, size } of pack.files) {
		const key = PATH_KEY_RE.exec(path)?.[1];
		if (key) {
			hashes[key] = { sha256, size };
		}
	}
	const shown = new Set(pictures.map((picture) => picture.key));
	const gone = Object.keys(hashes).filter((key) => !shown.has(key)).length;
	const goneMax = Math.max(GONE_MAX, pack.files.length * GONE_MAX_SHARE);
	if (pictures.length === 0 || gone > goneMax) {
		return { gone, pictures: pictures.length, state: "held" };
	}

	const added = pictures.filter((picture) => !hashes[picture.key]);
	const results = await mapPool(added, DOWNLOADS_AT_ONCE, async (picture) => {
		signal?.throwIfAborted();
		const read = await hash(weareOriginalUrl(picture));
		// A key is the start of its file's MD5.
		if (!read.md5.startsWith(picture.key)) {
			throw new Error(`not the bytes of picture ${picture.key}`);
		}
		hashes[picture.key] = { sha256: read.sha256, size: read.size };
	});
	const failed = added
		.filter((_, i) => results[i]?.status === "rejected")
		.map((picture) => picture.key);
	if (failed.length > 0) {
		return { failed, state: "failed" };
	}

	// Staff may have hidden the pack or published another one meanwhile.
	const current = await ContentPackModel.exists({
		key: WEARE_PACK.key,
		published: true,
		treeHash: pack.treeHash,
	});
	if (!current) {
		return { state: "skipped" };
	}
	const { pack: published } = await publishPack(
		wearePackInput(wearePackFiles(pictures, hashes))
	);
	return {
		added: added.length,
		gone,
		pictures: published.fileCount,
		state: "published",
		version: published.version,
	};
}
