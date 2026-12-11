import type { TfClass } from "@/lib/class-avatar";
import { TF_CLASSES } from "@/lib/class-avatar";
import type { WornView } from "./engine";
import type { WornItem, WornLook } from "./look";

/** What the render page draws, read from its query string. */
export interface RenderRequest {
	background: "transparent" | "team";
	look: WornLook;
	/** Same-origin path of the manifest the look resolves through. */
	manifestUrl: string;
	view: WornView;
}

type Query = Record<string, string | string[] | undefined>;

// Only the asset tool's own output: /assets/tf2/<patch>/manifest.json.
const MANIFEST = /^\/assets\/tf2\/[\w.-]{1,40}\/manifest\.json$/u;
const MAX_ITEMS = 8;
const MAX_LOOK_LENGTH = 2000;
const NUMBER_FIELDS = [
	"def",
	"effect",
	"paint",
	"paint2",
	"quality",
	"style",
] as const;

const one = (value: string | string[] | undefined): string | undefined =>
	Array.isArray(value) ? value[0] : value;

const isClass = (value: unknown): value is TfClass =>
	typeof value === "string" &&
	(TF_CLASSES as readonly string[]).includes(value);

/** One worn item: whole numbers in range only, anything else drops the item. */
function parseItem(raw: unknown): WornItem | null {
	if (typeof raw !== "object" || raw === null) {
		return null;
	}
	const source = raw as Record<string, unknown>;
	const item: Partial<WornItem> = {};
	for (const field of NUMBER_FIELDS) {
		const value = source[field];
		if (value === undefined) {
			continue;
		}
		if (
			typeof value !== "number" ||
			!Number.isInteger(value) ||
			value < 0 ||
			value > 0xff_ff_ff
		) {
			return null;
		}
		item[field] = value;
	}
	return item.def === undefined ? null : (item as WornItem);
}

/**
 * `?manifest=/assets/tf2/<patch>/manifest.json&look=<json>&view=bust|full|head&bg=transparent|team`
 * where look is `{ class, team?, items: [{ def, effect?, paint?, ... }] }`.
 * Anything malformed gives null (the page answers 404): the page draws
 * nothing it was not asked for in the agreed shape.
 */
export function parseRenderRequest(query: Query): RenderRequest | null {
	const manifestUrl = one(query.manifest);
	const rawLook = one(query.look);
	if (
		!(manifestUrl && rawLook && MANIFEST.test(manifestUrl)) ||
		rawLook.length > MAX_LOOK_LENGTH
	) {
		return null;
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(rawLook);
	} catch {
		return null;
	}
	if (typeof parsed !== "object" || parsed === null) {
		return null;
	}
	const source = parsed as Record<string, unknown>;
	if (
		!(isClass(source.class) && Array.isArray(source.items)) ||
		source.items.length > MAX_ITEMS
	) {
		return null;
	}
	const items = source.items.map(parseItem);
	if (items.some((item) => item === null)) {
		return null;
	}
	return {
		background: one(query.bg) === "team" ? "team" : "transparent",
		look: {
			class: source.class,
			items: items as WornItem[],
			team: source.team === "blu" ? "blu" : "red",
		},
		manifestUrl,
		view: parseView(one(query.view)),
	};
}

/** `full`, `head` (the bounty trophy), or `bust` for anything else. */
export function parseView(value: string | undefined): WornView {
	return value === "full" || value === "head" ? value : "bust";
}
