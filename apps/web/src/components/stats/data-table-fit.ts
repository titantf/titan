import type { ReactNode } from "react";

/** What a table knows of a column's place when the page is narrow. */
export interface FitColumn {
	/**
	 * "name": takes the room the others leave and cuts its text, so the table
	 * never runs off the side. "always": shown on every screen. The other
	 * columns of a table with a name column show where they have room.
	 */
	fit?: "always" | "name";
	header: ReactNode;
	id: string;
	/** About how wide it is in pixels, where the header does not tell. */
	width?: number;
}

/** The least and the usual room of the name column. */
const NAME = { least: 140, usual: 240 };
/** The arrow in the header of the sorted column. */
const ARROW = 16;

/** From this width of the table on, in pixels (Tailwind reads the classes here). */
const STEPS = [
	{ cell: "", from: 288, menu: "hidden", name: "w-auto max-w-56" },
	{
		cell: "hidden @min-[20.5rem]:table-cell",
		from: 328,
		menu: "@min-[20.5rem]:hidden",
		name: "@min-[20.5rem]:w-auto @min-[20.5rem]:max-w-56",
	},
	{
		cell: "hidden @sm:table-cell",
		from: 384,
		menu: "@sm:hidden",
		name: "@sm:w-auto @sm:max-w-56",
	},
	{
		cell: "hidden @md:table-cell",
		from: 448,
		menu: "@md:hidden",
		name: "@md:w-auto @md:max-w-56",
	},
	{
		cell: "hidden @lg:table-cell",
		from: 512,
		menu: "@lg:hidden",
		name: "@lg:w-auto @lg:max-w-56",
	},
	{
		cell: "hidden @xl:table-cell",
		from: 576,
		menu: "@xl:hidden",
		name: "@xl:w-auto @xl:max-w-56",
	},
	{
		cell: "hidden @2xl:table-cell",
		from: 672,
		menu: "@2xl:hidden",
		name: "@2xl:w-auto @2xl:max-w-56",
	},
	{
		cell: "hidden @3xl:table-cell",
		from: 768,
		menu: "@3xl:hidden",
		name: "@3xl:w-auto @3xl:max-w-56",
	},
	{
		cell: "hidden @4xl:table-cell",
		from: 896,
		menu: "@4xl:hidden",
		name: "@4xl:w-auto @4xl:max-w-56",
	},
	{
		cell: "hidden @5xl:table-cell",
		from: 1024,
		menu: "@5xl:hidden",
		name: "@5xl:w-auto @5xl:max-w-56",
	},
	{
		cell: "hidden @min-[68rem]:table-cell",
		from: 1088,
		menu: "@min-[68rem]:hidden",
		name: "@min-[68rem]:w-auto @min-[68rem]:max-w-56",
	},
	{
		cell: "hidden @7xl:table-cell",
		from: 1280,
		menu: "@7xl:hidden",
		name: "@7xl:w-auto @7xl:max-w-56",
	},
] as const;

/** The first step with room for `width`; none: no table here is that wide. */
const stepFor = (width: number) => STEPS.find((step) => step.from >= width);

/** Its own width, or what its header takes (12 px letters and the padding). */
const widthOf = ({ header, width }: FitColumn): number =>
	width ??
	(typeof header === "string" ? Math.max(52, 16 + header.length * 6) : 72);

/**
 * Which columns a table shows at which width of its own, as classes per
 * column. The sorted column is always there, the others join from left to
 * right as they get room, so nothing is cut off at the side. Null: a table
 * without a name column keeps the classes of its columns.
 */
export function fitColumns(
	columns: readonly FitColumn[],
	sortedId: string | undefined
): { cells: Record<string, string>; menu: string | null } | null {
	const name = columns.find((c) => c.fit === "name");
	if (!name) {
		return null;
	}
	const kept = (c: FitColumn) => c.fit !== undefined || c.id === sortedId;
	const cells: Record<string, string> = {};
	let used = NAME.least + (sortedId === undefined ? 0 : ARROW);
	for (const c of columns) {
		if (kept(c) && c !== name) {
			used += widthOf(c);
		}
	}
	let menu: string | null = null;
	for (const c of columns) {
		if (!kept(c)) {
			used += widthOf(c);
			const step = stepFor(used);
			cells[c.id] = step?.cell ?? "hidden";
			menu = step?.menu ?? "";
		}
	}
	cells[name.id] =
		`w-full min-w-0 max-w-0 overflow-x-clip ${stepFor(used - NAME.least + NAME.usual)?.name ?? ""}`.trim();
	return { cells, menu };
}

/**
 * The columns worth drawing: not the ones that no screen has room for. Those
 * are in the sort menu, and come into the table once it is sorted by them.
 */
export const drawnColumns = <C extends FitColumn>(
	columns: readonly C[],
	fit: ReturnType<typeof fitColumns>
): C[] => columns.filter(({ id }) => fit?.cells[id] !== "hidden");
