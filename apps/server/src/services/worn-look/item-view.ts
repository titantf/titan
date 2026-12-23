// One worn cosmetic as stored by `players.look`, and as the site draws it.
// Shared by the "Worn in game" card and the bounty heads (#52).
import type { WornItem } from "@hype/contracts/worn-look";

export interface StoredItem {
	def: number;
	effect?: number | null;
	model?: string | null;
	paint?: number | null;
	/** The BLU colour of a team paint. */
	paint2?: number | null;
	quality?: number | null;
	style?: number | null;
}

export function itemView(item: StoredItem, team: "blu" | "red"): WornItem {
	const teamPaint = team === "blu" ? item.paint2 : null;
	return {
		def: item.def,
		effect: item.effect ?? null,
		model: item.model ?? null,
		paint: teamPaint ?? item.paint ?? null,
		quality: item.quality ?? null,
		style: item.style ?? null,
	};
}
