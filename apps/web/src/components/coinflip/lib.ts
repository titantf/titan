import type { Side } from "./types";

/** Legacy ItemImage() (shared resolver). */
export { itemImageUrl } from "@/lib/items";

export const SIDE_LABEL: Record<Side, string> = { 1: "Red", 2: "Blue" };

export const SIDE_DOT: Record<Side, string> = {
	1: "bg-red-500",
	2: "bg-sky-500",
};

const WHITESPACE = /\s+/u;

export const initials = (name: string) =>
	name
		.split(WHITESPACE)
		.filter(Boolean)
		.slice(0, 2)
		.map((w) => w[0]?.toUpperCase() ?? "")
		.join("") || "?";

/** Legacy namecolor_site (hex without '#'), adjusted to stay readable in both themes. */
export { nameColorStyle } from "@/lib/name-color";

/** "d-m-Y h:i:s A" style timestamp used by the legacy fair pages. */
export const formatDateTime = (iso: string | null) =>
	iso
		? new Date(iso).toLocaleString("en-GB", {
				day: "2-digit",
				hour: "2-digit",
				hour12: true,
				minute: "2-digit",
				month: "2-digit",
				second: "2-digit",
				year: "numeric",
			})
		: "—";
