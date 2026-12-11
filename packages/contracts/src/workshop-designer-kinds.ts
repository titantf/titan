/**
 * The kinds of the Item Designer, as data: one entry per item a player can
 * make on the site. `./workshop-designer` re-exports this next to the
 * lookups and the `function` formats.
 *
 * The eight text kinds are the game's text item types (`ITEM_EFFECTS` in
 * `./item-effects`): their names, limits, placeholders and slots come from
 * there, so the designer can never allow what the game refuses.
 */
import type { ItemEffectSpec } from "./item-effects";
import { ITEM_EFFECTS } from "./item-effects";

export const DESIGNER_KIND_IDS = [
	"name-tag",
	"name-dye",
	"chat-dye",
	"prefix-divider",
	"hud-title",
	"join-message",
	"leave-message",
	"join-team-message",
	"death-card",
	"spectator-tag",
	"dead-tag",
	"battle-call",
	"death-cry",
	"medic-cry",
	"taunt-reaction",
	"ubercharge-reaction",
	"rem",
	"dispenser-theme",
] as const;
export type DesignerKindId = (typeof DESIGNER_KIND_IDS)[number];

/**
 * What the player has to provide for a kind: a name tag (multi-colour
 * text), two team colours, one colour, a sound, or one line of plain text
 * with a colour (`text` is the game's rules for that line).
 */
export type DesignerNeeds = "tag" | "team-colors" | "color" | "sound" | "text";

export interface DesignerKind {
	/** Which drawing `GeneratedItemArt` uses for the item card. */
	art: "chat-dye" | "music" | "name-dye" | "sound" | "tag";
	/** One line for the kind picker. */
	blurb: string;
	/** How the game stores it (the store item's `function`). */
	game: string;
	id: DesignerKindId;
	/** The workshop item type it submits as (a `WorkshopFilter` name). */
	itemType: string;
	label: string;
	/** Why the maximum length is what it is (sound kinds). */
	limitReason?: string;
	/** The game restarts the sound while it plays (Dispenser Theme). */
	loop?: boolean;
	/** Longest clip in seconds (sound kinds). */
	maxSeconds?: number;
	/** Shortest clip in seconds (sound kinds). */
	minSeconds?: number;
	needs: DesignerNeeds;
	/** Loadout slot id; for sounds also the folder in the content pack. */
	slot: number | null;
	/** The game's text item type (`needs: "text"`): limits and placeholders. */
	text?: ItemEffectSpec;
}

/** The designer's id and card art of each text item type of the game. */
const TEXT_KIND_OF: Record<
	string,
	{ art: DesignerKind["art"]; id: DesignerKindId }
> = {
	"Dead Tag": { art: "tag", id: "dead-tag" },
	"Death Card": { art: "chat-dye", id: "death-card" },
	"Hud Title": { art: "tag", id: "hud-title" },
	"Join Message": { art: "chat-dye", id: "join-message" },
	"Join Team Message": { art: "chat-dye", id: "join-team-message" },
	"Leave Message": { art: "chat-dye", id: "leave-message" },
	"Prefix Divider": { art: "tag", id: "prefix-divider" },
	"Spectator Tag": { art: "tag", id: "spectator-tag" },
};

/** What staff copy into a text item: the game's `#RRGGBB|<text>`. */
function textGame(spec: ItemEffectSpec): string {
	const base =
		'The function is "#RRGGBB|<text>": one of the game\'s 16 colours, a |, then the text.';
	if (!spec.placeholders.includes("name")) {
		return base;
	}
	return spec.placeholders.includes("team")
		? `${base} {name} becomes the player's name, {team} the team (RED or BLU).`
		: `${base} {name} becomes the player's name.`;
}

/** The eight text kinds, in the game's order (Chat Bubbles are made by staff). */
const TEXT_KINDS: DesignerKind[] = ITEM_EFFECTS.flatMap((spec) => {
	const of = TEXT_KIND_OF[spec.type];
	if (!of) {
		return [];
	}
	return [
		{
			art: of.art,
			blurb: spec.where,
			game: textGame(spec),
			id: of.id,
			itemType: spec.type,
			label: spec.label,
			needs: "text" as const,
			slot: spec.slots[0]?.slot ?? null,
			text: spec,
		},
	];
});

/**
 * Maximum lengths come from how the game plays each sound and from the
 * files in the content pack (`titantf/Titan-DLC`, read 1 Dec 2026; length
 * estimated as file size over the bit rate of the first MP3 frame, all
 * 44.1 kHz):
 * - slot 6 (Battle Call): 2 files, 128 kbit/s, about 1.7 s and 4.9 s;
 * - slot 7 (Medic Cry): 24 files, 128 kbit/s, 0.5 s to 1.5 s (median 0.7 s);
 * - slot 9 (Ubercharge Reaction): 2 files, 160 kbit/s, about 13.0 s and 14.1 s;
 * - slot 24 (REM): 1 file, 128 kbit/s, about 17.2 s;
 * - slots 8, 15 and 22 have no files in that checkout.
 */
export const DESIGNER_KINDS: readonly DesignerKind[] = [
	{
		art: "tag",
		blurb: "A title shown before or after your name in chat.",
		game: "The text is the store item's name after \"Name Tag: \" (a * puts it after the name, #RRGGBB switches colour). The function is the tag's colour.",
		id: "name-tag",
		itemType: "Name Tag",
		label: "Name Tag",
		needs: "tag",
		slot: 3,
	},
	{
		art: "name-dye",
		blurb: "Your name's colour in chat: one for RED, one for BLU.",
		game: "The function is two hex colours: red,blu.",
		id: "name-dye",
		itemType: "Name Dye",
		label: "Name Dye",
		needs: "team-colors",
		slot: 4,
	},
	{
		art: "chat-dye",
		blurb: "The colour of everything you type in chat.",
		game: "The function is one hex colour.",
		id: "chat-dye",
		itemType: "Chat Dye",
		label: "Chat Dye",
		needs: "color",
		slot: 5,
	},
	...TEXT_KINDS,
	{
		art: "sound",
		blurb: "A shout you fire with the bc command.",
		game: "The function is the sound's file name. Played from the player on the voice channel; a new call cuts the last one.",
		id: "battle-call",
		itemType: "Battle Call",
		label: "Battle Call",
		limitReason:
			"A call is a shout, and a new one cuts the last. The calls in the game today run about 2 to 5 seconds.",
		maxSeconds: 5,
		minSeconds: 0.3,
		needs: "sound",
		slot: 6,
	},
	{
		art: "sound",
		blurb: "What everyone hears when you die.",
		game: "The function is the sound's file name. Played once from the player on death.",
		id: "death-cry",
		itemType: "Death Cry",
		label: "Death Cry",
		limitReason:
			"It plays once when you die and should be over before you respawn.",
		maxSeconds: 4,
		minSeconds: 0.3,
		needs: "sound",
		slot: 15,
	},
	{
		art: "sound",
		blurb: "Replaces your MEDIC! call.",
		game: "The function is the sound's file name. Played with the MEDIC! voice command.",
		id: "medic-cry",
		itemType: "Medic Cry",
		label: "Medic Cry",
		limitReason:
			"Players call for a Medic again and again. The medic cries in the game today run 0.5 to 1.5 seconds.",
		maxSeconds: 3,
		minSeconds: 0.3,
		needs: "sound",
		slot: 7,
	},
	{
		art: "sound",
		blurb: "Replaces the guitar of the Shred Alert taunt.",
		game: "The function is the sound's file name. Replaces player/brutal_legend_taunt.wav while the player taunts.",
		id: "taunt-reaction",
		itemType: "Taunt Reaction",
		label: "Taunt Reaction",
		limitReason: "The taunt it replaces lasts about 5 seconds.",
		maxSeconds: 6,
		minSeconds: 0.3,
		needs: "sound",
		slot: 8,
	},
	{
		art: "sound",
		blurb: "Plays from you and your patient when you pop an ÜberCharge.",
		game: "The function is the sound's file name. Played from the Medic and the patient when the charge is deployed.",
		id: "ubercharge-reaction",
		itemType: "Ubercharge Reaction",
		label: "Ubercharge Reaction",
		limitReason:
			"An ÜberCharge lasts 8 seconds. 10 seconds covers it with a short tail.",
		maxSeconds: 10,
		minSeconds: 0.3,
		needs: "sound",
		slot: 9,
	},
	{
		art: "music",
		blurb: "Round End Music: plays for the whole server when a round is won.",
		game: "The function is the sound's file name. Played to every player on teamplay_round_win.",
		id: "rem",
		itemType: "REM",
		label: "Round End Music",
		limitReason:
			"The time between the win and the next round is about 15 seconds. The REM in the game today runs about 17 seconds.",
		maxSeconds: 20,
		minSeconds: 1,
		needs: "sound",
		slot: 24,
	},
	{
		art: "music",
		blurb: "Music that loops from your dispenser while it stands.",
		game: 'The function is "<sound>,<loop seconds>": the game starts the sound again every <loop seconds> until the dispenser is gone.',
		id: "dispenser-theme",
		itemType: "Dispenser Theme",
		label: "Dispenser Theme",
		limitReason:
			"It repeats for as long as the dispenser stands, so a short loop is enough. 30 seconds keeps the file small.",
		loop: true,
		maxSeconds: 30,
		minSeconds: 2,
		needs: "sound",
		slot: 22,
	},
];
