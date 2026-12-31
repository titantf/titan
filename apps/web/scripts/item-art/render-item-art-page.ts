// Runs in the browser for render-item-art.ts: loads the site's display font,
// draws each item named in ?items= and hands them back as WebP (the item
// picture and its 256px shop tile copy) and PNG (for review), or an error
// message. An item with load()
// fetches its real model or renders first (titan#1130); one with draw() is
// made of finished 2D renders and goes through composeItem(); one with a glow
// (the Legend Eggs) is drawn on its own stage by renderGlowItem().
import { backblings } from "./backblings-scene.js";
import {
	horsemannEgg,
	saxtonHaleEgg,
	zombieHordeEgg,
} from "./boss-egg-scene.js";
import { bountyBalloon } from "./bounty-balloon-scene.js";
import { bountyHead } from "./bounty-head-scene.js";
import { buddyBond } from "./buddy-bond-scene.js";
import {
	bankNote,
	mvmCashPackHuge,
	mvmCashPackJackpot,
	mvmCashPackLarge,
} from "./cash-piles-scene.js";
import { mvmCashTrolley } from "./cash-trolley-scene.js";
import { chatMegaphone } from "./chat-megaphone-scene.js";
import { congaLine } from "./conga-line-scene.js";
import { contractBooster } from "./contract-booster-scene.js";
import { crumpkinPatch } from "./crumpkin-patch-scene.js";
import { deflator } from "./deflator-scene.js";
import { chaosRtd, sameRtd } from "./dice-scene.js";
import { discoMusic } from "./disco-music-scene.js";
import { duckRain } from "./duck-rain-scene.js";
import { dudNuke } from "./dud-nuke-scene.js";
import { emoteSpray } from "./emote-spray-scene.js";
import { encoreTicket } from "./encore-ticket-scene.js";
import {
	emoteEnlarger,
	lootRadar,
	royalDelivery,
	spinTheWheel,
} from "./event-items-scene.js";
import {
	callOfSentry,
	launchpad,
	riseFromTheDead,
	shield,
} from "./field-items-scene.js";
import { fireworksFinale } from "./fireworks-finale-scene.js";
import { fireworksShow } from "./fireworks-show-scene.js";
import { floss } from "./floss-scene.js";
import { ragdollGold } from "./gold-statue-scene.js";
import { goldenKey } from "./golden-key-scene.js";
import { grandFinale } from "./grand-finale-scene.js";
import { graveSurprise } from "./grave-surprise-scene.js";
import {
	gravestoneCommon,
	gravestoneEpic,
	gravestoneLegendary,
	gravestoneRare,
	gravestoneUncommon,
} from "./gravestone-scene.js";
import { halloweenSpells } from "./halloween-spell-scene.js";
import { hauntTicket } from "./haunt-ticket-scene.js";
import { hotPotato } from "./hot-potato-scene.js";
import { composeItem, renderItem } from "./item-art-stage.js";
import { itemStills } from "./item-art-stills";
import { juggernautDisc } from "./juggernaut-disc-scene.js";
import { kickYourself } from "./kick-boot-scene.js";
import { killFeedGlow } from "./kill-feed-glow-scene.js";
import {
	legendEgg1,
	legendEgg2,
	legendEgg3,
	legendEgg4,
	legendEgg5,
	legendEgg6,
	legendEgg7,
} from "./legend-egg-scene.js";
import { renderGlowItem } from "./legend-egg-stage.js";
import { mapBallot } from "./map-ballot-scene.js";
import { medalShower } from "./medal-shower-scene.js";
import { changeClass, giantYourself } from "./mercs-scene.js";
import {
	hudTitle,
	joinMessage,
	leaveMessage,
	teamMessage,
} from "./message-prop-scenes.js";
import { miniMonoculus } from "./mini-monoculus-scene.js";
import { moonBoots } from "./moon-boots-scene.js";
import { mvmCashPack } from "./mvm-cash-pack-scene.js";
import { noPicture } from "./no-picture-scene.js";
import { partyPack } from "./party-pack-scene.js";
import { partyPopper } from "./party-popper-scene.js";
import { petEggs } from "./pet-egg-scene.js";
import { pinata } from "./pinata-scene.js";
import {
	cashMagnet,
	luckyRtd,
	struckByLightning,
	teamCriticals,
} from "./power-items-scene.js";
import {
	ragdollAsh,
	ragdollBurning,
	ragdollDecapitated,
	ragdollDissolve,
	ragdollElectrocuted,
	ragdollGibs,
	ragdollIce,
	ragdollLaunch,
	ragdollRandom,
	ragdollShatter,
} from "./ragdoll-scene.js";
import { redPacket } from "./red-packet-scene.js";
import { robotHeads } from "./robot-heads-scene.js";
import { showdown } from "./showdown-scene.js";
import { simonSays } from "./simon-says-scene.js";
import { slenderDisc } from "./slender-disc-scene.js";
import {
	airDive,
	chainLightning,
	meteorShower,
	spellCaller,
} from "./spell-items-scene.js";
import { tauntMusic } from "./taunt-music-scene.js";
import { tauntDancers } from "./taunt-scene.js";
import { randomTeleport } from "./teleport-scene.js";
import {
	chatBubble,
	deadTag,
	deathCard,
	divider,
	spectatorTag,
} from "./text-prop-scenes.js";
import { timeCapsule } from "./time-capsule-scene.js";
import {
	armageddon,
	botSpawner,
	megaHulk,
	royalTitan,
} from "./titan-items-scene.js";
import { titleResizer } from "./title-resizer-scene.js";
import {
	blackHole,
	mirror,
	royaleEmote,
	royaleEmoteMythic,
	timeController,
} from "./trick-items-scene.js";
import { triviaBlitz } from "./trivia-blitz-scene.js";
import { uberMusic } from "./uber-music-scene.js";
import { upgradeMusicLostTune } from "./upgrade-music-scene.js";
import {
	weaponReinforcementKitBlueprint,
	weaponReinforcementKitBlueprintBulk,
	weaponRepairKitBlueprint,
	weaponRepairKitBlueprintBulk,
} from "./weapon-blueprint-scene.js";
import { weaponReinforcementKit, weaponRepairKit } from "./weapon-kit-scene.js";
import { weatherMachine } from "./weather-machine-scene.js";
import {
	giftapult,
	giftWrap,
	mvmTourTicket,
	necroSmashEveryone,
} from "./wiki-icon-scene.js";

interface ItemArt {
	draw?: unknown;
	glow?: number[];
	load?: () => Promise<void>;
	[key: string]: unknown;
}

const items: Record<string, ItemArt> = {
	"air-dive": airDive,
	armageddon,
	"bank-note": bankNote,
	"black-hole": blackHole,
	"bot-spawner": botSpawner,
	"bounty-balloon": bountyBalloon,
	"bounty-head": bountyHead,
	"buddy-bond": buddyBond,
	"call-of-sentry": callOfSentry,
	"cash-magnet": cashMagnet,
	"chain-lightning": chainLightning,
	"change-class": changeClass,
	"chaos-rtd": chaosRtd,
	"chat-megaphone": chatMegaphone,
	"conga-line": congaLine,
	"contract-booster": contractBooster,
	"crumpkin-patch": crumpkinPatch,
	deflator,
	"duck-rain": duckRain,
	"dud-nuke": dudNuke,
	"emote-enlarger": emoteEnlarger,
	"emote-spray": emoteSpray,
	"encore-ticket": encoreTicket,
	"fireworks-finale": fireworksFinale,
	"fireworks-show": fireworksShow,
	floss,
	"giant-yourself": giantYourself,
	"gift-wrap": giftWrap,
	giftapult,
	"golden-key": goldenKey,
	"grand-finale": grandFinale,
	"grave-surprise": graveSurprise,
	"haunt-ticket": hauntTicket,
	"horsemann-egg": horsemannEgg,
	"hot-potato": hotPotato,
	"juggernaut-disc": juggernautDisc,
	"kick-yourself": kickYourself,
	"kill-feed-glow": killFeedGlow,
	"legend-egg-1": legendEgg1,
	"legend-egg-2": legendEgg2,
	"legend-egg-3": legendEgg3,
	"legend-egg-4": legendEgg4,
	"legend-egg-5": legendEgg5,
	"legend-egg-6": legendEgg6,
	"legend-egg-7": legendEgg7,
	launchpad,
	"loot-radar": lootRadar,
	"lucky-rtd": luckyRtd,
	"map-ballot": mapBallot,
	"medal-shower": medalShower,
	"mega-hulk": megaHulk,
	"meteor-shower": meteorShower,
	"mini-monoculus": miniMonoculus,
	mirror,
	"moon-boots": moonBoots,
	"mvm-cash-pack": mvmCashPack,
	"mvm-cash-pack-huge": mvmCashPackHuge,
	"mvm-cash-pack-jackpot": mvmCashPackJackpot,
	"mvm-cash-pack-large": mvmCashPackLarge,
	"mvm-cash-trolley": mvmCashTrolley,
	"mvm-tour-ticket": mvmTourTicket,
	"necro-smash-everyone": necroSmashEveryone,
	"no-picture": noPicture,
	"party-pack": partyPack,
	"party-popper": partyPopper,
	pinata,
	"ragdoll-ash": ragdollAsh,
	"ragdoll-burning": ragdollBurning,
	"ragdoll-decapitated": ragdollDecapitated,
	"ragdoll-dissolve": ragdollDissolve,
	"ragdoll-electrocuted": ragdollElectrocuted,
	"ragdoll-gibs": ragdollGibs,
	"ragdoll-gold": ragdollGold,
	"ragdoll-ice": ragdollIce,
	"ragdoll-launch": ragdollLaunch,
	"ragdoll-random": ragdollRandom,
	"ragdoll-shatter": ragdollShatter,
	"random-teleport": randomTeleport,
	"red-packet": redPacket,
	"rise-from-the-dead": riseFromTheDead,
	"royal-delivery": royalDelivery,
	"royal-titan": royalTitan,
	"royale-emote": royaleEmote,
	"royale-emote-mythic": royaleEmoteMythic,
	"same-rtd": sameRtd,
	"saxton-hale-egg": saxtonHaleEgg,
	shield,
	showdown,
	"simon-says": simonSays,
	"slender-disc": slenderDisc,
	"spell-caller": spellCaller,
	"spin-the-wheel": spinTheWheel,
	"struck-by-lightning": struckByLightning,
	"team-criticals": teamCriticals,
	"time-capsule": timeCapsule,
	"time-controller": timeController,
	"title-resizer": titleResizer,
	"trivia-blitz": triviaBlitz,
	"upgrade-music-lost-tune": upgradeMusicLostTune,
	"weapon-reinforcement-kit": weaponReinforcementKit,
	"weapon-reinforcement-kit-blueprint": weaponReinforcementKitBlueprint,
	"weapon-reinforcement-kit-blueprint-bulk":
		weaponReinforcementKitBlueprintBulk,
	"weapon-repair-kit": weaponRepairKit,
	"weapon-repair-kit-blueprint": weaponRepairKitBlueprint,
	"weapon-repair-kit-blueprint-bulk": weaponRepairKitBlueprintBulk,
	"weather-machine": weatherMachine,
	"zombie-horde-egg": zombieHordeEgg,
	...backblings,
	...petEggs,
	...robotHeads,
	...halloweenSpells,
	...tauntDancers,
	...tauntMusic,
	...discoMusic,
	...uberMusic,
};
/**
 * The props of the text items (titan#1497), without their words: these belong
 * in public/art/drawn at 384px, and are drawn only when they are named.
 */
const props: Record<string, ItemArt> = {
	"chat-bubble": chatBubble,
	"dead-tag": deadTag,
	"death-card": deathCard,
	divider,
	"gravestone-common": gravestoneCommon,
	"gravestone-epic": gravestoneEpic,
	"gravestone-legendary": gravestoneLegendary,
	"gravestone-rare": gravestoneRare,
	"gravestone-uncommon": gravestoneUncommon,
	"hud-title": hudTitle,
	"join-message": joinMessage,
	"leave-message": leaveMessage,
	"spectator-tag": spectatorTag,
	"team-message": teamMessage,
};
/** The item on the stage it belongs to. */
function drawn(item: ItemArt) {
	if (item.draw) {
		return composeItem(512, item);
	}
	const render = item.glow ? renderGlowItem : renderItem;
	return render(512, "ItemDisplay", item);
}
const result = window as unknown as {
	itemError?: string;
	itemPictures?: Record<string, string>;
};
try {
	const font = new FontFace("ItemDisplay", "url(/display.ttf)");
	document.fonts.add(await font.load());
	const wanted = (
		new URLSearchParams(location.search).get("items") ??
		Object.keys(items).join()
	).split(",");
	const chosen = wanted.map((name) => {
		const item = items[name] ?? props[name];
		if (!item) {
			throw new Error(`unknown item ${name}`);
		}
		return [name, item] as const;
	});
	// Fetch every real model and render first, then draw one at a time.
	await Promise.all(chosen.map(([, item]) => item.load?.()));
	const pictures: Record<string, string> = {};
	for (const [name, item] of chosen) {
		Object.assign(pictures, itemStills(name, drawn(item)));
	}
	result.itemPictures = pictures;
} catch (e) {
	result.itemError = String((e as Error).stack ?? e);
}
