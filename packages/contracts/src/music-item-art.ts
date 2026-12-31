// The picture of every Taunt Music and Ubercharge Music track (#5173), by item name: files in
// apps/web/public/art/items, drawn by apps/web/scripts/item-art
// (taunt-music-scene.js, disco-music-scene.js, uber-music-scene.js). On the old
// site all tracks of a kind shared one picture. The server swaps that one for
// the track's own (services/commerce/item-gaps.ts), and the item editor
// refuses a new track without one (services/inventory/staff-items/rules.ts).
import { chemistrySetOf } from "./item-art";
import { NO_ITEM_PICTURE } from "./items";

export const MUSIC_ITEM_ART: Readonly<Record<string, string>> = {
	"Disco Fever: Aurea Carmina": "art/items/taunt-music-aurea-carmina.webp",
	"Disco Fever: Smooth Fever": "art/items/taunt-music-smooth-fever.webp",
	"Disco Fever: Stayin' Alive": "art/items/taunt-music-stayin-alive.webp",
	"Disco Fever: Who Like to Party!":
		"art/items/taunt-music-who-like-to-party.webp",
	Explosion: "art/items/taunt-music-explosion.webp",
	"Shred Alert: All Star": "art/items/taunt-music-all-star.webp",
	"Shred Alert: Brutal Legend": "art/items/taunt-music-brutal-legend.webp",
	"Shred Alert: Don't Fear The Reaper":
		"art/items/taunt-music-dont-fear-the-reaper.webp",
	"Shred Alert: F-Zero": "art/items/taunt-music-f-zero.webp",
	"Shred Alert: Metal Fortress": "art/items/taunt-music-metal-fortress.webp",
	"Shred Alert: No Name 1": "art/items/taunt-music-no-name-1.webp",
	"Shred Alert: No Name 2": "art/items/taunt-music-no-name-2.webp",
	"Shred Alert: No Name 3": "art/items/taunt-music-no-name-3.webp",
	"Shred Alert: No Name 4": "art/items/taunt-music-no-name-4.webp",
	"Shred Alert: No Name 5": "art/items/taunt-music-no-name-5.webp",
	"Shred Alert: No Name 6": "art/items/taunt-music-no-name-6.webp",
	"Shred Alert: No Name 7": "art/items/taunt-music-no-name-7.webp",
	"Shred Alert: No Name 8": "art/items/taunt-music-no-name-8.webp",
	"Shred Alert: No Name 9": "art/items/taunt-music-no-name-9.webp",
	"Shred Alert: No Name 10": "art/items/taunt-music-no-name-10.webp",
	"Shred Alert: No Name 11": "art/items/taunt-music-no-name-11.webp",
	"Shred Alert: No Name 12": "art/items/taunt-music-no-name-12.webp",
	"Shred Alert: No Name 13": "art/items/taunt-music-no-name-13.webp",
	"Shred Alert: No Name 14": "art/items/taunt-music-no-name-14.webp",
	"Shred Alert: No Name 16": "art/items/taunt-music-no-name-16.webp",
	"Shred Alert: No Name 17": "art/items/taunt-music-no-name-17.webp",
	"Shred Alert: No Name 18": "art/items/taunt-music-no-name-18.webp",
	"Shred Alert: No Name 19": "art/items/taunt-music-no-name-19.webp",
	"Shred Alert: No Name 20": "art/items/taunt-music-no-name-20.webp",
	"Shred Alert: No Name 21": "art/items/taunt-music-no-name-21.webp",
	"Shred Alert: No Name 22": "art/items/taunt-music-no-name-22.webp",
	"Shred Alert: No Name 23": "art/items/taunt-music-no-name-23.webp",
	"Shred Alert: No Name 24": "art/items/taunt-music-no-name-24.webp",
	"Shred Alert: No Name 26": "art/items/taunt-music-no-name-26.webp",
	"Shred Alert: Reimu Hakurei": "art/items/taunt-music-reimu-hakurei.webp",
	"Shred Alert: Seven Nation Army":
		"art/items/taunt-music-seven-nation-army.webp",
	"Shred Alert: Skolldir": "art/items/taunt-music-skolldir.webp",
	"Ubercharge Music: Bonkumiru": "art/items/uber-music-bonkumiru.webp",
	"Ubercharge Music: Brave Heart": "art/items/uber-music-brave-heart.webp",
	"Ubercharge Music: Brave Heart Tri":
		"art/items/uber-music-brave-heart-tri.webp",
	"Ubercharge Music: Call on Me": "art/items/uber-music-call-on-me.webp",
	"Ubercharge Music: Chau Chau": "art/items/uber-music-chau-chau.webp",
	"Ubercharge Music: Dark Chest of Wonder":
		"art/items/uber-music-dark-chest-of-wonder.webp",
	"Ubercharge Music: Dark Matter": "art/items/uber-music-dark-matter.webp",
	"Ubercharge Music: Darude Sandstorm":
		"art/items/uber-music-darude-sandstorm.webp",
	"Ubercharge Music: Dream a Dream": "art/items/uber-music-dream-a-dream.webp",
	"Ubercharge Music: Dream an Über": "art/items/uber-music-dream-an-uber.webp",
	"Ubercharge Music: Ducktales": "art/items/uber-music-ducktales.webp",
	"Ubercharge Music: Everything Will Freeze":
		"art/items/uber-music-everything-will-freeze.webp",
	"Ubercharge Music: HEYYEYAAEYAAAEYAEYAA":
		"art/items/uber-music-heyyeyaaeyaaaeyaeyaa.webp",
	"Ubercharge Music: Here Comes the Money":
		"art/items/uber-music-here-comes-the-money.webp",
	"Ubercharge Music: Hymn of Weekend":
		"art/items/uber-music-hymn-of-weekend.webp",
	"Ubercharge Music: Jet Set Radio": "art/items/uber-music-jet-set-radio.webp",
	"Ubercharge Music: Leeroy Jenkins":
		"art/items/uber-music-leeroy-jenkins.webp",
	"Ubercharge Music: Lol, Internet": "art/items/uber-music-lol-internet.webp",
	"Ubercharge Music: Madeon": "art/items/uber-music-madeon.webp",
	"Ubercharge Music: Mario Kart 64": "art/items/uber-music-mario-kart-64.webp",
	"Ubercharge Music: Metal Sonic": "art/items/uber-music-metal-sonic.webp",
	"Ubercharge Music: Overwatch": "art/items/uber-music-overwatch.webp",
	"Ubercharge Music: Pendulum": "art/items/uber-music-pendulum.webp",
	"Ubercharge Music: Puyo Tetris Fever Theme":
		"art/items/uber-music-puyo-tetris-fever.webp",
	"Ubercharge Music: Puyo2 Fever Theme":
		"art/items/uber-music-puyo2-fever.webp",
	"Ubercharge Music: Seven Nation Army":
		"art/items/uber-music-seven-nation-army.webp",
	"Ubercharge Music: Show Me Your Bba Sae":
		"art/items/uber-music-show-me-your-bba-sae.webp",
	"Ubercharge Music: Sonic 3": "art/items/uber-music-sonic-3.webp",
	"Ubercharge Music: SpaceStar": "art/items/uber-music-spacestar.webp",
	"Ubercharge Music: Steins;Gate Okarin":
		"art/items/uber-music-steins-gate-okarin.webp",
	"Ubercharge Music: Super Mario Galaxy":
		"art/items/uber-music-super-mario-galaxy.webp",
	"Ubercharge Music: TF2 Theme": "art/items/uber-music-tf2-theme.webp",
	"Ubercharge Music: Ubercharge Remix":
		"art/items/uber-music-ubercharge-remix.webp",
	"Ubercharge Music: Wubububub": "art/items/uber-music-wubububub.webp",
};

/** The item types whose every item has a picture of its own. */
const OWN_PICTURE_TYPES: ReadonlySet<string> = new Set([
	"Taunt Reaction",
	"Ubercharge Reaction",
]);

/** The pictures the tracks shared: taunt_effect_3.png, ubercharge_effect.png... */
export const SHARED_MUSIC_PICTURE =
	/^\/*(?:assets\/)?images\/items\/(?:taunt|ubercharge)_effect(?:_\d+)?\.png$/;

interface MusicItem {
	image?: string | null;
	name?: string | null;
	type?: string | null;
}

/** The picture of a track, or of a Chemistry Set that shows the shared one. */
export function musicItemPicture(item: MusicItem): string | null {
	const name = item.name ?? "";
	const isMusic =
		OWN_PICTURE_TYPES.has(item.type ?? "") ||
		SHARED_MUSIC_PICTURE.test(item.image ?? "");
	return isMusic
		? (MUSIC_ITEM_ART[chemistrySetOf(name)?.target ?? name] ?? null)
		: null;
}

/** Whether a track would show no picture, or one it shares with another. */
export function lacksOwnMusicPicture(item: MusicItem): boolean {
	if (!OWN_PICTURE_TYPES.has(item.type ?? "")) {
		return false;
	}
	const image = (item.image ?? "").trim();
	const own = musicItemPicture(item);
	if (
		!image ||
		NO_ITEM_PICTURE.test(image) ||
		SHARED_MUSIC_PICTURE.test(image)
	) {
		return own === null;
	}
	return image !== own && Object.values(MUSIC_ITEM_ART).includes(image);
}
