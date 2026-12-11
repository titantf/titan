// Sample players and owned flair for the flair preview board: made-up
// Steam ids and loadouts, shaped into each surface's author type.
import type { ChatAuthor } from "@hype/contracts/chat";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { ForumAuthor } from "@hype/contracts/forum";
import type { PlayerRef } from "@hype/contracts/stats";

import type { UserHit } from "@/components/core/types";
import type { AuthorSummary } from "@/components/social/types";

export interface Sample {
	flair: FlairLoadout | null;
	name: string;
	nameColor: string;
	steamId: string;
}

export const steam = (n: number) =>
	`765611980000000${String(n).padStart(2, "0")}`;

export const PLAYERS: Sample[] = [
	{
		flair: {
			frame: "frame-spectrum",
			hat: "hat-crown",
			nameStyle: "name-spectrum",
			nameplate: "plate-spectrum",
		},
		name: "Kettle Drum",
		nameColor: "",
		steamId: steam(1),
	},
	{
		flair: { frame: "frame-ember", nameplate: "plate-dusk" },
		name: "Mossy",
		nameColor: "22c55e",
		steamId: steam(2),
	},
	{ flair: null, name: "Plain Jane", nameColor: "", steamId: steam(3) },
	{
		flair: { hat: "hat-party", nameStyle: "name-sunrise" },
		name: "Confetti Bandit",
		nameColor: "",
		steamId: steam(4),
	},
	{
		flair: {
			frame: "frame-laurel",
			hat: "hat-halo",
			nameStyle: "name-glow",
			nameplate: "plate-scan",
		},
		name: "A really long player name that has to truncate",
		nameColor: "f97316",
		steamId: steam(5),
	},
	{
		flair: {
			hat: "hat-santa-2026",
			nameStyle: "name-mono",
			nameplate: "plate-grid",
		},
		name: "Snowplow",
		nameColor: "",
		steamId: steam(6),
	},
];

export const asRef = (p: Sample): PlayerRef => ({
	avatar: "",
	flair: p.flair,
	name: p.name,
	nameColor: p.nameColor ? `#${p.nameColor}` : "",
	steamId: p.steamId,
});

export const asChat = (p: Sample, level: number): ChatAuthor => ({
	avatar: "",
	badge: level > 40 ? "plus" : null,
	flair: p.flair,
	level,
	levelBucket: Math.min(9, Math.floor(level / 10)),
	name: p.name,
	nameColor: p.nameColor,
	steamId: p.steamId,
	userId: null,
});

export const asForum = (p: Sample): ForumAuthor => ({
	avatar: "",
	badge: null,
	flair: p.flair,
	id: p.steamId,
	name: p.name,
	nameColor: p.nameColor,
	steamId: p.steamId,
});

export const asUser = (p: Sample, level: number): UserHit => ({
	avatar: "",
	flair: p.flair,
	legacyId: null,
	level,
	name: p.name,
	nameColor: p.nameColor,
	steamId: p.steamId,
	userId: p.steamId,
	username: null,
});

export const asAuthor = (p: Sample, level: number): AuthorSummary => ({
	avatar: "",
	badge: level > 40 ? { kind: "plus", label: "Titan+" } : null,
	flair: p.flair,
	id: p.steamId,
	legacyId: null,
	level,
	name: p.name,
	nameColor: p.nameColor,
	plus: level > 40,
	role: "user",
	steamId: p.steamId,
	username: null,
});

export const pick = (i: number): Sample =>
	PLAYERS[i % PLAYERS.length] as Sample;

export const CHAT_LINES = [
	"anyone up for a payload round on badwater?",
	"gg, that last push was close",
	"who has the medic unlock for the event",
	"brb, coffee",
	"the new map rotation is great",
	"queue is open, join up",
];

export const SELF = {
	avatar: "",
	name: "Kettle Drum",
	nameColor: "",
	steamId: steam(1),
};

export const SAMPLE_OWNED = new Set([
	"hat-party",
	"hat-crown",
	"hat-halo",
	"hat-santa-2026",
	"frame-ring",
	"frame-spectrum",
	"plate-dusk",
	"plate-spectrum",
	"effect-sparkle",
	"backdrop-dusk",
	"backdrop-spectrum",
	"banner-dusk",
	"banner-spectrum",
	"name-sunrise",
	"name-spectrum",
]);
