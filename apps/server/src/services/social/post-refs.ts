// Blog and patch context of system posts (kind "blog" / "patch"): one query
// per kind for a whole page of posts. Used by ./posts.ts serializePosts.
import { BlogPostModel, mongoose, PatchModel } from "@hype/db";

import { PUBLISHED } from "./content-common";
import { isObjectIdString } from "./ids";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

/** The fields of a post these lookups read. */
export interface RefPost {
	kind: string;
	payload?: unknown;
	refId?: string | null;
}

/** Lookup key of the blog / patch a system post refers to ("<ObjectId>" or "legacy:<n>"). */
export function refKey(p: RefPost): string | null {
	if (p.kind !== "blog" && p.kind !== "patch") {
		return null;
	}
	if (p.refId && isObjectIdString(p.refId)) {
		return p.refId;
	}
	const payload = (p.payload ?? {}) as Record<string, unknown>;
	const legacy =
		p.kind === "blog" ? payload.legacyBlogId : payload.legacyPatchId;
	return typeof legacy === "number" ? `legacy:${legacy}` : null;
}

function splitKeys(keys: string[]) {
	const ids: ObjectIdT[] = [];
	const legacy: number[] = [];
	for (const key of keys) {
		if (key.startsWith("legacy:")) {
			legacy.push(Number(key.slice(7)));
		} else {
			ids.push(new ObjectId(key));
		}
	}
	return { $or: [{ _id: { $in: ids } }, { legacyId: { $in: legacy } }] };
}

function indexByKey<T>(
	docs: { _id: ObjectIdT; legacyId?: unknown }[],
	map: (doc: never) => T
): Map<string, T> {
	const out = new Map<string, T>();
	for (const doc of docs) {
		const value = map(doc as never);
		out.set(String(doc._id), value);
		if (typeof doc.legacyId === "number" || typeof doc.legacyId === "string") {
			out.set(`legacy:${doc.legacyId}`, value);
		}
	}
	return out;
}

/**
 * Resolve blog / patch context for system posts of kind blog / patch. A blog
 * post that is not published has none: its title is not public (#4503).
 */
export async function loadRefs(posts: readonly RefPost[]) {
	const blogKeys: string[] = [];
	const patchKeys: string[] = [];
	for (const p of posts) {
		const key = refKey(p);
		if (key) {
			(p.kind === "blog" ? blogKeys : patchKeys).push(key);
		}
	}
	const [blogs, patches] = await Promise.all([
		blogKeys.length > 0
			? BlogPostModel.find({ ...splitKeys(blogKeys), ...PUBLISHED })
					.select("title banner legacyId")
					.lean()
			: Promise.resolve([]),
		patchKeys.length > 0
			? PatchModel.find(splitKeys(patchKeys))
					.select("number banner legacyId")
					.lean()
			: Promise.resolve([]),
	]);
	return {
		blogBy: indexByKey(
			blogs,
			(b: { _id: ObjectIdT; banner?: string; title?: string }) => ({
				banner: b.banner ?? "",
				id: String(b._id),
				title: b.title ?? "",
			})
		),
		patchBy: indexByKey(patches, (p: { banner?: string; number: string }) => ({
			banner: p.banner ?? "",
			number: p.number,
		})),
	};
}

export type Refs = Awaited<ReturnType<typeof loadRefs>>;
