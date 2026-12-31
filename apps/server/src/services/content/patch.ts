// One file into or out of a published pack, keeping the rest of its list
// (#679). `publishPack` (./store) replaces the whole list; this changes one
// entry with compare-and-set, so a publish at the same moment is not lost:
// the change is made again on the newer list. A changed list is a new pack
// version, which launchers fetch; an unchanged one keeps its version.
import { ContentPackModel } from "@hype/db";

import { oneFolderSpelling } from "./folder-case";
import {
	type ContentFileInput,
	computeManifestHash,
	computeTreeHash,
	defaultVersion,
	publishPackInput,
	sortFiles,
	toManifest,
	totalSize,
} from "./manifest";

const TRIES = 5;

/** The pack holds another file under this path; it is never replaced. */
export class PackPathTakenError extends Error {
	constructor(path: string) {
		super(`The launcher pack already has another file at ${path}`);
		this.name = "PackPathTakenError";
	}
}

export type PackChange =
	{ add: ContentFileInput } | { remove: { path: string; sha256: string } };

/** The list after the change, or null when it is that way already (pure). */
export function patchFiles(
	files: readonly ContentFileInput[],
	change: PackChange
): ContentFileInput[] | null {
	const target = "add" in change ? change.add : change.remove;
	const there = fileAt(files, target.path);
	if ("add" in change) {
		if (!there) {
			return sortFiles(oneFolderSpelling([...files, change.add]));
		}
		if (there.sha256 !== change.add.sha256) {
			throw new PackPathTakenError(change.add.path);
		}
		return null;
	}
	// Only the very file that was added; another one at this path stays.
	return there?.sha256 === target.sha256
		? files.filter((file) => file !== there)
		: null;
}

export type PatchResult = "changed" | "no-pack" | "unchanged";

export async function patchPack(
	key: string,
	change: PackChange,
	now = new Date()
): Promise<PatchResult> {
	for (let attempt = 0; attempt < TRIES; attempt += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each try reads what the last one lost to
		const doc = await ContentPackModel.findOne({ key }).lean();
		if (!doc) {
			return "no-pack";
		}
		const files = patchFiles(doc.files as ContentFileInput[], change);
		if (!files) {
			return "unchanged";
		}
		publishPackInput.shape.files.parse(files);
		const treeHash = computeTreeHash(files);
		const fields = {
			fileCount: files.length,
			files,
			publishedAt: now,
			totalSize: totalSize(files),
			treeHash,
			version: defaultVersion(treeHash, now),
		};
		const saved = await ContentPackModel.updateOne(
			{ _id: doc._id, treeHash: doc.treeHash, updatedAt: doc.updatedAt },
			{
				$set: {
					...fields,
					manifestHash: computeManifestHash(toManifest({ ...doc, ...fields })),
				},
			}
		);
		if (saved.matchedCount > 0) {
			return "changed";
		}
	}
	throw new Error(`Content pack ${key} kept changing; try again`);
}

/** The files a pack lists; null when there is no such pack. */
export async function packFiles(
	key: string
): Promise<ContentFileInput[] | null> {
	const doc = await ContentPackModel.findOne({ key }, { files: 1 }).lean<{
		files?: ContentFileInput[];
	}>();
	return doc ? (doc.files ?? []) : null;
}

/** The pack's file at this path (paths on Windows ignore case). */
export const fileAt = (
	files: readonly ContentFileInput[],
	path: string
): ContentFileInput | undefined =>
	files.find((file) => file.path.toLowerCase() === path.toLowerCase());

/**
 * The public address the pack's files are under, read from the files it
 * lists already: their address is it, their path and `?v=<hash>`. Null when
 * that cannot be told.
 */
export function packBaseUrl(files: readonly ContentFileInput[]): string | null {
	for (const file of files) {
		const suffix = `/${file.path.split("/").map(encodeURIComponent).join("/")}`;
		const url = file.url.split("?")[0] ?? "";
		if (url.endsWith(suffix)) {
			return url.slice(0, -suffix.length);
		}
	}
	return null;
}
