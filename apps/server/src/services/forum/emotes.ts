// Read-only access to the chat package's emotes (legacy `emote` /
// `emote_favourite`) for reactions, the emote picker and `:name:` rendering.
import type { EmoteLite } from "@hype/contracts/forum";
import { EmoteFavouriteModel, EmoteModel } from "@hype/db";
import type { ObjectId } from "./mongo";
import { Types } from "./mongo";

export type { EmoteLite } from "@hype/contracts/forum";

interface EmoteRow {
	_id: ObjectId;
	creatorId?: ObjectId | null;
	image: string;
	name: string;
}

const PROJECTION = { creatorId: 1, image: 1, name: 1 } as const;

const toLite = (doc: EmoteRow, viewerId?: string): EmoteLite => ({
	id: String(doc._id),
	image: doc.image,
	mine: viewerId !== undefined && String(doc.creatorId ?? "") === viewerId,
	name: doc.name,
});

const toObjectIds = (ids: Iterable<string | ObjectId>) =>
	[...new Set([...ids].map(String))]
		.filter((id) => Types.ObjectId.isValid(id))
		.map((id) => new Types.ObjectId(id));

export async function findEmotesByIds(
	ids: Iterable<string | ObjectId>
): Promise<Map<string, EmoteLite>> {
	const objectIds = toObjectIds(ids);
	if (objectIds.length === 0) {
		return new Map();
	}
	const docs = await EmoteModel.find({ _id: { $in: objectIds } })
		.select(PROJECTION)
		.lean<EmoteRow[]>();
	return new Map(docs.map((d) => [String(d._id), toLite(d)]));
}

/** Emotes by `:name:` (names are unique case-insensitively). */
export async function findEmotesByNames(
	names: Iterable<string>
): Promise<Map<string, EmoteLite>> {
	const list = [...new Set(names)].slice(0, 100);
	if (list.length === 0) {
		return new Map();
	}
	const docs = await EmoteModel.find({ name: { $in: list } })
		.collation({ locale: "en", strength: 2 })
		.select(PROJECTION)
		.lean<EmoteRow[]>();
	const byLower = new Map(docs.map((d) => [d.name.toLowerCase(), toLite(d)]));
	const map = new Map<string, EmoteLite>();
	for (const name of list) {
		const emote = byLower.get(name.toLowerCase());
		if (emote) {
			map.set(name, emote);
		}
	}
	return map;
}

export async function emoteExists(id: string): Promise<boolean> {
	if (!Types.ObjectId.isValid(id)) {
		return false;
	}
	return Boolean(await EmoteModel.exists({ _id: new Types.ObjectId(id) }));
}

/** Emote picker: My Emotes / My Favourites / All Emotes (legacy load_markdown + reaction picker). */
export async function emotePicker(viewerId?: string): Promise<{
	all: EmoteLite[];
	favourites: EmoteLite[];
	mine: EmoteLite[];
}> {
	const [docs, favs] = await Promise.all([
		EmoteModel.find()
			.select(PROJECTION)
			.collation({ locale: "en", strength: 2 })
			.sort({ name: 1 })
			.limit(2000)
			.lean<EmoteRow[]>(),
		viewerId && Types.ObjectId.isValid(viewerId)
			? EmoteFavouriteModel.find({ userId: new Types.ObjectId(viewerId) })
					.select({ emoteId: 1 })
					.limit(2000)
					.lean()
			: Promise.resolve([]),
	]);
	const favouriteIds = new Set(favs.map((f) => String(f.emoteId)));
	const list = docs.map((d) => toLite(d, viewerId));
	return {
		all: list.filter((e) => !(e.mine || favouriteIds.has(e.id))),
		favourites: list.filter((e) => favouriteIds.has(e.id)),
		mine: list.filter((e) => e.mine),
	};
}
