/**
 * The sound settings: what the servers may play for the player, and how loud.
 * Rows of `./player-settings`.
 */
import { FREE_MENTION_SOUNDS, type FreeMentionSound } from "./mention-sounds";
import {
	flag,
	percent,
	type SettingOption,
	type SettingSurface,
} from "./player-setting-types";

/** A mention sound plays in game and on the site (#2013). */
const BOTH: readonly SettingSurface[] = ["game", "site"];
const GAME: readonly SettingSurface[] = ["game"];

/** The free mention sounds by their place in the list, which is what is stored. */
const MENTION_CHOICES: readonly SettingOption<number>[] =
	FREE_MENTION_SOUNDS.map(({ flag: off, name }: FreeMentionSound, value) => ({
		...(off ? { flag: off } : {}),
		label: name,
		value,
	}));

export const SOUND_SETTINGS = [
	flag("mute", "Custom Item Sounds", false, {
		description:
			"Battle Cries, Dispenser Music, REMs. They download in game when you allow custom downloads, or with Titan Launcher.",
		inverted: true,
	}),
	percent("volume", "Volume", 0),
	{
		...percent("radioVolume", "Radio Volume", 10),
		description: "How loud !radio plays.",
		// Named here too: beside rows that have a `usedBy`, TypeScript drops a row
		// written like this one from the list's type when it has none.
		usedBy: GAME,
	},
	flag("music", "Server Music", true, {
		description: "All music Titan plays, and !radio. In game: !music.",
	}),
	flag("levelUpSounds", "Level Up Sounds", true, {
		description: "Your level-up sound and other players' voice lines.",
	}),
	flag("lootSounds", "Loot Sounds", true, {
		description: "Supply drops, supply chests, fragments and item drops.",
	}),
	flag("saySounds", "Say Sounds", true, {
		description: "Hear the sounds players start from chat.",
	}),
	flag("saySoundsChat", "Say Sound Messages", true),
	flag("entranceThemes", "Entrance Themes", true, {
		description: "Hear the themes of players who join.",
	}),
	{
		...flag("mentionSounds", "Mention Sounds", true, {
			description:
				"Hear a sound when somebody mentions you, in game and on titan.tf.",
		}),
		usedBy: BOTH,
	},
	{
		...percent("mentionSoundVolume", "Mention Sound Volume", 10),
		usedBy: BOTH,
		shownWhen: { key: "mentionSounds", value: true },
	},
	{
		default: 0,
		description: "A Mention Sound item in your loadout plays instead.",
		key: "mentionSound" as const,
		label: "Free Mention Sound",
		options: MENTION_CHOICES,
		shownWhen: { key: "mentionSounds", value: true },
		type: "choice" as const,
		usedBy: BOTH,
	},
	flag("merchantVoices", "Merchant Voices", true, {
		description: "Hear the merchants on the map talk when you are near them.",
	}),
	flag("roundStartMusic", "Round Start Music", true, {
		description: "Hear the music of a random player when a round starts.",
	}),
	flag("roundEndMusic", "Round End Music", true, {
		description: "Hear the music of other players when a round ends.",
	}),
	flag("seasonalMusic", "Seasonal Spawn Music", true, {
		description:
			"TF2's own holiday music in your spawn room. Only during seasonal events.",
		seasonal: true,
	}),
];
