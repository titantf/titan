/**
 * The kinds of the Item Designer, as data: one entry per item a player can
 * make on the site. `./workshop-designer` re-exports this next to the
 * lookups and the `function` formats.
 *
 * Which item types players make, and in which group of the picker, is in
 * `./item-types`: a new shop type is added there first.
 *
 * The text kinds are the game's text item types (`ITEM_EFFECTS` in
 * `./item-effects`): their names, limits, placeholders and slots come from
 * there, so the designer can never allow what the game refuses.
 */
import {
	BUILDING_TITLE_ITEM_TYPE,
	BUILDING_TITLE_NAME_PREFIX,
	BUILDING_TITLE_SLOT_ID,
} from "./building-titles";
import {
	DEATH_RAGDOLL_ITEM_TYPE,
	DEATH_RAGDOLL_SLOT_ID,
} from "./death-ragdolls";
import type { PieceKind } from "./flair-piece-id";
import { ITEM_EFFECTS, type ItemEffectSpec } from "./item-effects";
import { PAINT_CAN_TYPE } from "./item-paint";
import {
	MENTION_SOUND_ITEM_TYPE,
	MENTION_SOUND_MAX_SECONDS,
	MENTION_SOUND_SLOT_ID,
} from "./mention-sounds";
import {
	TITLE_ITEM_TYPE,
	TITLE_NAME_PREFIX,
	TITLE_SLOT_ID,
} from "./player-titles";
import {
	type DesignerPicture,
	PICTURE_DESIGNER_KINDS,
} from "./workshop-picture-kinds";
import { PIECE_DESIGNER_KINDS } from "./workshop-piece-kinds";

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
	"chat-bubble",
	"gravestone-message",
	"title",
	"building-title",
	"paint-can",
	"death-ragdoll",
	"battle-call",
	"death-cry",
	"medic-cry",
	"mention-sound",
	"taunt-reaction",
	"ubercharge-reaction",
	"charge-reaction",
	"rem",
	"dispenser-theme",
	"spawn-music",
	"upgrade-music",
	"nameplate",
	"avatar-frame",
	"name-style",
	"trail",
	"emote",
	"badge",
] as const;
export type DesignerKindId = (typeof DESIGNER_KIND_IDS)[number];

/**
 * What the player has to provide for a kind: a name tag (multi-colour
 * text), two team colours, one colour, a sound, one line of plain text with
 * a colour (`text` is the game's rules for that line), a title (words with a
 * colour or a gradient, `title` is its rules), a paint (a colour or a
 * gradient), the look of a dead body, a whole look for the website (`piece`:
 * which one, ./flair-piece), or a picture (./workshop-picture-kinds).
 */
export type DesignerNeeds =
	| "tag"
	| "team-colors"
	| "color"
	| "sound"
	| "text"
	| "title"
	| "paint"
	| "ragdoll"
	| "piece"
	| "picture";

export interface DesignerKind {
	/**
	 * What the item card draws: one of the drawings of `GeneratedItemArt`, a
	 * Paint Can in its paint, the picture of a death ragdoll's look, the
	 * designed look itself, or the picture the player made.
	 */
	art:
		| "chat-dye"
		| "music"
		| "name-dye"
		| "paint-can"
		| "picture"
		| "ragdoll"
		| "site-look"
		| "sound"
		| "tag";
	/** One line for the kind picker. */
	blurb: string;
	/** The game draws the text in this colour whatever is picked: no picker. */
	fixedColor?: string;
	/** How the game stores it (the store item's `function`). */
	game: string;
	id: DesignerKindId;
	/** The workshop item type it submits as (a `WorkshopFilter` name). */
	itemType: string;
	label: string;
	/** Why the maximum length is what it is (sound kinds). */
	limitReason?: string;
	/** The game starts the sound again while it plays (the looped music). */
	loop?: boolean;
	/** Longest clip in seconds (sound kinds). */
	maxSeconds?: number;
	/** Shortest clip in seconds (sound kinds). */
	minSeconds?: number;
	needs: DesignerNeeds;
	/** How the game uses its picture (`needs: "picture"`). */
	picture?: DesignerPicture;
	/** Which look of the website it makes (`needs: "piece"`). */
	piece?: PieceKind;
	/** Loadout slot id; for sounds also the folder in the content pack. */
	slot: number | null;
	/** The game's text item type (`needs: "text"`): limits and placeholders. */
	text?: ItemEffectSpec;
	/** The rules of a title (`needs: "title"`). */
	title?: {
		/** Takes a moving or pulsing gradient, not only one colour. */
		gradient: boolean;
		maxLength: number;
		/** What the store item's name starts with. */
		prefix: string;
	};
}

/** Longest title a player can design (the game's name line holds it). */
const TITLE_MAX_LENGTH = 24;
/** TF2 draws its callouts in white on red. */
const CALLOUT_TEXT = "ffffff";

/** The designer's id and card art of each text item type of the game. */
const TEXT_KIND_OF: Record<
	string,
	{ art: DesignerKind["art"]; fixedColor?: string; id: DesignerKindId }
> = {
	"Chat Bubble": {
		art: "chat-dye",
		fixedColor: CALLOUT_TEXT,
		id: "chat-bubble",
	},
	"Dead Tag": { art: "tag", id: "dead-tag" },
	"Death Card": { art: "chat-dye", id: "death-card" },
	"Gravestone Message": {
		art: "chat-dye",
		fixedColor: CALLOUT_TEXT,
		id: "gravestone-message",
	},
	"Hud Title": { art: "tag", id: "hud-title" },
	"Join Message": { art: "chat-dye", id: "join-message" },
	"Join Team Message": { art: "chat-dye", id: "join-team-message" },
	"Leave Message": { art: "chat-dye", id: "leave-message" },
	"Prefix Divider": { art: "tag", id: "prefix-divider" },
	"Spectator Tag": { art: "tag", id: "spectator-tag" },
};

/** How the game stores a text item: the game's `#RRGGBB|<text>`. */
function textGame(spec: ItemEffectSpec, fixed: boolean): string {
	const base = fixed
		? 'The function is "#RRGGBB|<text>". The game draws the text in white in its own red callout, whatever the colour.'
		: 'The function is "#RRGGBB|<text>": the colour, a |, then the text.';
	if (!spec.placeholders.includes("name")) {
		return base;
	}
	return spec.placeholders.includes("team")
		? `${base} {name} becomes the player's name, {team} the team (RED or BLU).`
		: `${base} {name} becomes the player's name.`;
}

/** The text kinds, in the game's order. */
const TEXT_KINDS: DesignerKind[] = ITEM_EFFECTS.flatMap((spec) => {
	const of = TEXT_KIND_OF[spec.type];
	if (!of) {
		return [];
	}
	return [
		{
			art: of.art,
			blurb: spec.where,
			...(of.fixedColor ? { fixedColor: of.fixedColor } : {}),
			game: textGame(spec, Boolean(of.fixedColor)),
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
		label: "Name Paint",
		needs: "team-colors",
		slot: 4,
	},
	{
		art: "chat-dye",
		blurb: "The colour of everything you type in chat.",
		game: "The function is one hex colour.",
		id: "chat-dye",
		itemType: "Chat Dye",
		label: "Chat Paint",
		needs: "color",
		slot: 5,
	},
	...TEXT_KINDS,
	{
		art: "tag",
		blurb:
			"Words above your head in the game, and after your name on the website.",
		game: 'The words are the store item\'s name after "Title: ". The function is the title\'s colour, or a gradient: "sweep 7 RRGGBB RRGGBB" moves through the colours in 7 seconds, "pulse" changes the whole title at once.',
		id: "title",
		itemType: TITLE_ITEM_TYPE,
		label: "Title",
		needs: "title",
		slot: TITLE_SLOT_ID,
		title: {
			gradient: true,
			maxLength: TITLE_MAX_LENGTH,
			prefix: TITLE_NAME_PREFIX,
		},
	},
	{
		art: "tag",
		blurb:
			"Words above your sentry gun, dispenser and teleporters, for players near them.",
		game: 'The words are the store item\'s name after "Building Title: ". The function is one hex colour.',
		id: "building-title",
		itemType: BUILDING_TITLE_ITEM_TYPE,
		label: "Building Title",
		needs: "title",
		slot: BUILDING_TITLE_SLOT_ID,
		title: {
			gradient: false,
			maxLength: TITLE_MAX_LENGTH,
			prefix: BUILDING_TITLE_NAME_PREFIX,
		},
	},
	{
		art: "paint-can",
		blurb:
			"Recolours one name tag, title, trail or backbling you own, like TF2's paint.",
		game: 'The function is the paint: one hex colour, or a gradient like a Title\'s ("sweep 7 RRGGBB RRGGBB"). Using the can puts the paint on one name tag, title, trail or backbling and uses the can up.',
		id: "paint-can",
		itemType: PAINT_CAN_TYPE,
		label: "Paint Can",
		needs: "paint",
		slot: null,
	},
	{
		art: "ragdoll",
		blurb: "How a dead body looks: yours, or those of the players you kill.",
		game: "The function is the look's name. The game shows it when the owner dies, or on the players they kill, by the slot it is worn in.",
		id: "death-ragdoll",
		itemType: DEATH_RAGDOLL_ITEM_TYPE,
		label: "Death Ragdoll",
		needs: "ragdoll",
		slot: DEATH_RAGDOLL_SLOT_ID,
	},
	{
		art: "sound",
		blurb: "A shout you fire with the bc command.",
		game: "The function is the sound's file name. Played from the player on the voice channel; a new call cuts the last one.",
		id: "battle-call",
		itemType: "Battle Call",
		label: "Battle Cry",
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
		label: "Medic Call",
		limitReason:
			"Players call for a Medic again and again. The medic calls in the game today run 0.5 to 1.5 seconds.",
		maxSeconds: 3,
		minSeconds: 0.3,
		needs: "sound",
		slot: 7,
	},
	{
		art: "sound",
		blurb: "Plays for you when somebody mentions you.",
		game: "The function is the sound's file name. Played for the mentioned player only, in game and on titan.tf.",
		id: "mention-sound",
		itemType: MENTION_SOUND_ITEM_TYPE,
		label: MENTION_SOUND_ITEM_TYPE,
		limitReason: "It can play every 2 seconds in a busy chat.",
		maxSeconds: MENTION_SOUND_MAX_SECONDS,
		minSeconds: 0.3,
		needs: "sound",
		slot: MENTION_SOUND_SLOT_ID,
	},
	{
		art: "sound",
		blurb: "Replaces the guitar of the Shred Alert taunt.",
		game: "The function is the sound's file name. Replaces player/brutal_legend_taunt.wav while the player taunts.",
		id: "taunt-reaction",
		itemType: "Taunt Reaction",
		label: "Taunt Music",
		limitReason: "The taunt it replaces lasts about 5 seconds.",
		maxSeconds: 6,
		minSeconds: 0.3,
		needs: "sound",
		slot: 8,
	},
	{
		art: "sound",
		blurb: "Plays from you when you pop an ÜberCharge.",
		game: "The function is the sound's file name. Played from the Medic and the patient when the charge is deployed.",
		id: "ubercharge-reaction",
		itemType: "Ubercharge Reaction",
		label: "Ubercharge Music",
		limitReason:
			"An ÜberCharge lasts 8 seconds. 10 seconds covers it with a short tail.",
		maxSeconds: 10,
		minSeconds: 0.3,
		needs: "sound",
		slot: 9,
	},
	{
		art: "sound",
		blurb: "Plays from you when you charge with a shield as a Demoman.",
		game: "The function is the sound's file name. Played from the Demoman when a shield charge starts.",
		id: "charge-reaction",
		itemType: "Charge Reaction",
		label: "Charge Music",
		limitReason:
			"A shield charge lasts 1.5 seconds and is ready again after about 12.",
		maxSeconds: 4,
		minSeconds: 0.3,
		needs: "sound",
		slot: 23,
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
		label: "Dispenser Music",
		limitReason:
			"It repeats for as long as the dispenser stands, so a short loop is enough. 30 seconds keeps the file small.",
		loop: true,
		maxSeconds: 30,
		minSeconds: 2,
		needs: "sound",
		slot: 22,
	},
	{
		art: "music",
		blurb: "Music that loops for you while you are in your spawn room.",
		game: 'The function is "<sound>,<loop seconds>": the game starts the sound again every <loop seconds> until you leave the spawn room.',
		id: "spawn-music",
		itemType: "Spawn Music",
		label: "Spawn Music",
		limitReason:
			"It repeats for as long as you stay in spawn, so a short loop is enough. 30 seconds keeps the file small.",
		loop: true,
		maxSeconds: 30,
		minSeconds: 2,
		needs: "sound",
		slot: 78,
	},
	{
		art: "music",
		blurb:
			"Music that loops for you at an upgrade station in Mann vs. Machine.",
		game: 'The function is "<sound>,<loop seconds>": the game starts the sound again every <loop seconds> until you leave the upgrade station.',
		id: "upgrade-music",
		itemType: "Upgrade Station Music",
		label: "Upgrade Station Music",
		limitReason:
			"It repeats for as long as you are at the station, so a short loop is enough. 30 seconds keeps the file small.",
		loop: true,
		maxSeconds: 30,
		minSeconds: 2,
		needs: "sound",
		slot: 81,
	},
	...PIECE_DESIGNER_KINDS,
	...PICTURE_DESIGNER_KINDS,
];
