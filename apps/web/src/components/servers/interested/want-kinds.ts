/**
 * What the kinds of things to play are called and drawn as (#2202): one table
 * for the list on the Play page, its filter and the picker.
 */
import type { PickKind } from "@hype/contracts/interested-limits";
import {
	BotIcon,
	ListVideoIcon,
	type LucideIcon,
	MapIcon,
	ScrollTextIcon,
	TimerIcon,
} from "lucide-react";

export const WANT_KINDS: Record<
	PickKind,
	{ Icon: LucideIcon; many: string; one: string }
> = {
	contract: { Icon: ScrollTextIcon, many: "Contracts", one: "Contract" },
	map: { Icon: MapIcon, many: "Maps", one: "Map" },
	mission: { Icon: BotIcon, many: "Missions", one: "Mission" },
	mode: { Icon: ListVideoIcon, many: "Playlists", one: "Playlist" },
	record: { Icon: TimerIcon, many: "Records", one: "Record" },
};
