// Database access for content packs.
import { ContentPackModel } from "@hype/db";
import type {
	ContentPackManifest,
	ContentPackSummary,
	PublishPackInput,
} from "./manifest";
import {
	computeManifestHash,
	computeTreeHash,
	defaultVersion,
	manifestEtag,
	publishPackInput,
	sortFiles,
	toManifest,
	toSummary,
	totalSize,
} from "./manifest";

export interface PublishResult {
	/** False when the file tree is identical to the current one (no-op). */
	changed: boolean;
	pack: ContentPackManifest;
}

/**
 * Creates or replaces a pack's manifest. Re-publishing an identical tree
 * keeps the existing version (so clients don't see a phantom update) but
 * still applies metadata changes (name, description, URLs, visibility).
 */
export async function publishPack(
	input: PublishPackInput,
	now = new Date()
): Promise<PublishResult> {
	const data = publishPackInput.parse(input);
	const files = sortFiles(data.files);
	const treeHash = computeTreeHash(files);
	const existing = await ContentPackModel.findOne({ key: data.key })
		.select("treeHash version publishedAt")
		.lean();
	const changed = existing?.treeHash !== treeHash;
	const version =
		data.version ??
		(changed || !existing ? defaultVersion(treeHash, now) : existing.version);
	const publishedAt =
		changed || !existing ? now : (existing.publishedAt ?? now);
	const fields = {
		description: data.description,
		fileCount: files.length,
		files,
		key: data.key,
		name: data.name,
		publishedAt,
		totalSize: totalSize(files),
		treeHash,
		version,
	};
	// Hash of the exact JSON served → the manifest's strong ETag.
	const manifestHash = computeManifestHash(toManifest(fields));

	const doc = await ContentPackModel.findOneAndUpdate(
		{ key: data.key },
		{
			$set: {
				...fields,
				manifestHash,
				published: data.published,
				sort: data.sort,
			},
		},
		{ returnDocument: "after", runValidators: true, upsert: true }
	).lean();
	if (!doc) {
		throw new Error(`Failed to publish content pack ${data.key}`);
	}
	return { changed, pack: toManifest(doc) };
}

/** Published packs, without file lists. */
export async function listPacks(): Promise<ContentPackSummary[]> {
	const docs = await ContentPackModel.find({ published: true })
		.select("-files")
		.sort({ key: 1, sort: 1 })
		.lean();
	return docs
		.sort((a, b) => a.sort - b.sort || a.key.localeCompare(b.key))
		.map(toSummary);
}

/** Full manifest of a published pack, or null. */
export async function getManifest(
	key: string
): Promise<ContentPackManifest | null> {
	const doc = await ContentPackModel.findOne({ key, published: true }).lean();
	return doc ? toManifest(doc) : null;
}

/** ETag of a published pack's manifest without loading its file list. */
export async function getManifestEtag(key: string): Promise<string | null> {
	const doc = await ContentPackModel.findOne({ key, published: true })
		.select("manifestHash treeHash version updatedAt")
		.lean();
	return doc ? manifestEtag(doc) : null;
}

const MANIFEST_CACHE_SIZE = 16;
/** Serialized manifests by pack key (validated against the current ETag). */
const manifestCache = new Map<string, { body: string; etag: string }>();

/**
 * Serialized manifest + its ETag. Served from an in-process cache while the
 * pack's ETag is unchanged, so repeated requests don't reload and
 * re-serialize thousands of files.
 */
export async function getManifestJson(
	key: string,
	currentEtag: string
): Promise<{ body: string; etag: string } | null> {
	const cached = manifestCache.get(key);
	if (cached?.etag === currentEtag) {
		// Refresh LRU position.
		manifestCache.delete(key);
		manifestCache.set(key, cached);
		return cached;
	}
	const doc = await ContentPackModel.findOne({ key, published: true }).lean();
	if (!doc) {
		manifestCache.delete(key);
		return null;
	}
	const entry = {
		body: JSON.stringify(toManifest(doc)),
		etag: manifestEtag(doc),
	};
	manifestCache.delete(key);
	manifestCache.set(key, entry);
	while (manifestCache.size > MANIFEST_CACHE_SIZE) {
		const oldest = manifestCache.keys().next().value;
		if (oldest === undefined) {
			break;
		}
		manifestCache.delete(oldest);
	}
	return entry;
}

/** Hides a pack from clients (installs stay; it shows as "no longer offered"). */
export async function unpublishPack(key: string): Promise<boolean> {
	const result = await ContentPackModel.updateOne(
		{ key },
		{ $set: { published: false } }
	);
	return result.matchedCount > 0;
}

/** Removes a pack (clients treat it as "no longer offered"; installs stay). */
export async function deletePack(key: string): Promise<boolean> {
	const result = await ContentPackModel.deleteOne({ key });
	return result.deletedCount > 0;
}
