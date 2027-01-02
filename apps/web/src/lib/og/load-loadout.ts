/**
 * The share cards of TF2 loadouts (#2031): a saved one, one whose items are
 * in its link, and a whole preset. Null when a signed-out visitor could not
 * open it, so a private one shares as the site.
 */
import { slugSchema } from "@hype/contracts/tf2-creations/common";
import type {
	Loadout,
	SharedPreset,
} from "@hype/contracts/tf2-creations/index";
import {
	type CatalogEntry,
	type ClassCatalog,
	catalogItem,
	DATA_FILES_URL,
	DEFAULT_ASSET_BASE,
	type ItemPick,
	iconUrl,
	type TeamId,
	type TfClass,
} from "@hype/tf-stage";

import { linkTitle } from "@/components/inventory/shared-loadout/asked-link";
import { classTitle } from "@/components/tf2/classes";
import { wornEntry } from "@/components/tf2/gold-items";
import { kitPicks } from "@/components/tf2/loadout-kit";
import { readLoadout } from "@/components/tf2/loadout-link";
import { ENV } from "@/env";
import { LOADOUTS_API_PATH } from "@/lib/tf2/loadouts";
import { PRESETS_API_PATH } from "@/lib/tf2/presets";

import type { DetailArt, DetailCardModel } from "./detail-card";
import { cardRead } from "./read";
import { clampText, countOf, formatCount } from "./text";
import { CARD_CACHE } from "./theme";

const ALT_TEXT = 200;
const TIMEOUT_MS = 4000;
/** The item lists change with a TF2 update; a day old is fine for a picture. */
const KEEP_MS = 24 * 3600 * 1000;

/** An item's name (`n`) and picture (`i`); some have no picture. */
type ItemFace = Pick<CatalogEntry, "i" | "n">;
type ItemFaces = ReadonlyMap<number, ItemFace>;
const NO_FACES: ItemFaces = new Map();

/** Only names and icons stay in memory: a whole class list is over 2 MB, which
 * is also more than Next's own cache takes. */
const lists = new Map<TfClass, { faces: Promise<ItemFaces>; until: number }>();

async function readFaces(cls: TfClass): Promise<ItemFaces> {
	const res = await fetch(
		new URL(`${DATA_FILES_URL}/items-${cls}.json`, ENV.SERVER_URL),
		{ cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) }
	);
	if (!res.ok) {
		throw new Error(`The items of the ${cls} answered ${res.status}`);
	}
	const catalog: ClassCatalog = await res.json();
	return new Map(
		Object.keys(catalog.items).flatMap((id) => {
			const entry = catalogItem(catalog, Number(id));
			return entry ? [[Number(id), { i: entry.i, n: entry.n }]] : [];
		})
	);
}

/** The names and icons of a class's items; none while they cannot be read. */
async function facesOf(cls: TfClass): Promise<ItemFaces> {
	const known = lists.get(cls);
	const list =
		known && known.until > Date.now()
			? known
			: { faces: readFaces(cls), until: Date.now() + KEEP_MS };
	lists.set(cls, list);
	try {
		return await list.faces;
	} catch (error) {
		console.error("[og] a loadout card without its items:", error);
		lists.delete(cls);
		return new Map();
	}
}

const classArt = (cls: TfClass, team: TeamId = "red"): DetailArt => ({
	kind: "cover",
	src: `/art/classes/${cls}-${team}.webp`,
});

interface Dressed {
	cls: TfClass;
	/** With TF2's number of the effect on it. */
	items: readonly (ItemPick & { unusual?: number })[];
	team?: TeamId;
}

/** The items as pictures and as words; the class itself without any. */
async function dressed({
	cls,
	items,
	team,
}: Dressed): Promise<{ art: DetailArt; names: string }> {
	const faces = items.length > 0 ? await facesOf(cls) : NO_FACES;
	const worn = items.flatMap((item) => {
		const face = faces.get(item.defindex);
		return face ? { ...wornEntry(item, face), unusual: item.unusual } : [];
	});
	const pictures = worn.flatMap(({ i: icon, unusual }) =>
		icon
			? {
					effect: unusual ? `/art/unusual/${unusual}.webp` : undefined,
					src: iconUrl(DEFAULT_ASSET_BASE, icon),
				}
			: []
	);
	return {
		art:
			pictures.length > 0
				? { items: pictures, kind: "items" }
				: classArt(cls, team),
		names: worn.map(({ n }) => n).join(", "),
	};
}

async function loadoutCard({
	cls,
	items,
	person,
	team,
	title,
}: Dressed & {
	person: DetailCardModel["person"];
	title: string;
}): Promise<DetailCardModel> {
	const { art, names } = await dressed({ cls, items, team });
	const className = classTitle(cls);
	return {
		alt: clampText(
			`${title}, a TF2 loadout for the ${className}${names ? `: ${names}` : ""}`,
			ALT_TEXT
		),
		art,
		facts: [
			{ label: "Class", value: className },
			{ label: "Items", value: formatCount(items.length) },
		],
		kind: "TF2 loadout",
		person,
		text: names,
		title,
	};
}

const maker = ({
	avatar,
	name,
}: Loadout["Detail"]["owner"]): DetailCardModel["person"] =>
	name === null ? null : { avatar, name };

/** One of the saved creations as a signed-out visitor gets it. */
async function creation<T>(
	path: string,
	slug: string | undefined
): Promise<T | null> {
	const known = slugSchema.safeParse(slug);
	return known.success
		? await cardRead<T>(`${path}/${known.data}`, CARD_CACHE.loadout)
		: null;
}

export async function loadLoadout(
	slug: string | undefined
): Promise<DetailCardModel | null> {
	const found = await creation<Loadout["Detail"]>(LOADOUTS_API_PATH, slug);
	return (
		found &&
		(await loadoutCard({
			cls: found.payload.class,
			items: found.payload.items,
			person: maker(found.owner),
			title: found.name,
		}))
	);
}

/** The card of the items in a link's query. */
export async function loadLink(
	search: string
): Promise<DetailCardModel | null> {
	const link = readLoadout(search);
	return (
		link &&
		(await loadoutCard({
			cls: link.cls,
			items: kitPicks(link.kit ?? {}),
			person: null,
			team: link.team,
			title: linkTitle(link),
		}))
	);
}

/** The first class of a preset in items, and every class by name. */
export async function loadPreset(
	slug: string | undefined
): Promise<DetailCardModel | null> {
	const found = await creation<SharedPreset["Detail"]>(PRESETS_API_PATH, slug);
	const first = found?.payload.loadouts[0];
	if (!(found && first)) {
		return null;
	}
	const { name, owner, payload } = found;
	const { art } = await dressed({ cls: first.class, items: first.items });
	const classes = payload.loadouts
		.map((loadout) => classTitle(loadout.class))
		.join(", ");
	const items = payload.loadouts.reduce(
		(sum, loadout) => sum + loadout.items.length,
		0
	);
	return {
		alt: clampText(
			`${name}, TF2 loadouts for ${countOf(payload.loadouts.length, "class", "classes")}: ${classes}`,
			ALT_TEXT
		),
		art,
		facts: [
			{ label: "Classes", value: formatCount(payload.loadouts.length) },
			{ label: "Items", value: formatCount(items) },
		],
		kind: "TF2 preset",
		person: maker(owner),
		text: classes,
		title: name,
	};
}
