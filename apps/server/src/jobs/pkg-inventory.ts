// Work package: inventory — extra scheduled jobs owned by this package (append here).
import { ensureBountyHeadItem } from "../services/bounty-heads/item";
import { countItemOwners } from "../services/chemistry/targets";
import { ensureThemeBundles } from "../services/commerce/theme-bundles";
import { ensureHeadItems } from "../services/game/items/head-items";
import { fillKeptWeaponPictures } from "../services/game/items/weapon-pictures";
import { returnBankedItems } from "../services/inventory";
import { ensureAfkSpriteItems } from "../services/inventory/afk-sprite-items";
import { ensureArtItems } from "../services/inventory/art-items";
import { ensureBackblingItems } from "../services/inventory/backbling-items";
import { backfillBasketGifts } from "../services/inventory/basket-gift-backfill";
import { ensureBuildingTitleItems } from "../services/inventory/building-title-items";
import { ensureCardSeries } from "../services/inventory/card-series";
import {
	fixCashPackPictures,
	fixCashPackText,
} from "../services/inventory/cash-packs";
import { fixAreaConsumableDurations } from "../services/inventory/consumable-durations";
import { fixConsumableTexts } from "../services/inventory/consumable-texts";
import { ensureDoubleXpItem } from "../services/inventory/double-xp-item";
import { ensureEmoteItems } from "../services/inventory/emote-items";
import { ensureEntranceSprayItems } from "../services/inventory/entrance-spray-items";
import { fixExpPackText } from "../services/inventory/exp-pack-text";
import { backfillGiftDrops } from "../services/inventory/gift-drops-backfill";
import { ensureGravestoneItems } from "../services/inventory/gravestone-items";
import { ensureHuntPrizeItems } from "../services/inventory/hunt-prize-items";
import {
	renameCashPacks,
	renameOldTypePrefixes,
	renameSongArtists,
	renameTitanChristmasItems,
} from "../services/inventory/item-name-prefixes";
import { backfillItemOrigins } from "../services/inventory/item-origin-backfill";
import { fixItemSearchNames } from "../services/inventory/item-search-names";
import { ensureItemTagItems } from "../services/inventory/item-tag-items";
import { fixLegendEggTexts } from "../services/inventory/legend-egg-text";
import { moveToLouderSounds } from "../services/inventory/louder-sounds";
import { fixMegaHulkText } from "../services/inventory/mega-hulk-text";
import { ensureMemeSoundItems } from "../services/inventory/meme-sounds";
import { ensureMentionSoundItems } from "../services/inventory/mention-sound-items";
import { ensureMiniHatItems } from "../services/inventory/mini-hat-items";
import { setMusicCovers } from "../services/inventory/music-covers";
import { ensureMusicItems } from "../services/inventory/music-items";
import { ensurePaintCanItems } from "../services/inventory/paint-items";
import { releasePetItems } from "../services/inventory/pet-items";
import { ensurePetTitleItems } from "../services/inventory/pet-title-items";
import { fixPinataText } from "../services/inventory/pinata-text";
import { ensureRagdollItems } from "../services/inventory/ragdoll-items";
import { ensureRedPacketItem } from "../services/inventory/red-packet";
import { ensureReleasedItems } from "../services/inventory/released-items";
import { ensureRoundMusicItems } from "../services/inventory/round-music-items";
import { fixSaxtonEggText } from "../services/inventory/saxton-egg-text";
import { ensureSaySoundItems } from "../services/inventory/say-sound-items";
import { ensureShopExclusives } from "../services/inventory/shop-exclusives";
import { ensureSiteItems } from "../services/inventory/site-items";
import {
	itemiseFlairUnlocks,
	itemiseWardrobeUnlocks,
} from "../services/inventory/site-unlocks";
import { ensureSpellItems } from "../services/inventory/spell-items";
import { invalidateItemCaches } from "../services/inventory/staff-items/audit";
import { retireDuplicateTagOnce } from "../services/inventory/staff-items/retire-duplicate";
import { retireUnusableItemsOnce } from "../services/inventory/staff-items/retire-unusable";
import {
	fixUnusableTexts,
	openableStocking,
} from "../services/inventory/stocking";
import { ensureStrangeItems } from "../services/inventory/strange-items";
import { ensureTauntItems } from "../services/inventory/taunt-items";
import {
	ensureTextItemStock,
	fixChatBubbleText,
	fixSpectatorTagText,
} from "../services/inventory/text-item-stock";
import { giveThemePieces } from "../services/inventory/theme-pieces";
import { ensureTimeCapsuleItem } from "../services/inventory/time-capsule-item";
import { ensureTitleResizerItem } from "../services/inventory/title-resizer-item";
import { ensureShopTitleItems } from "../services/inventory/title-shop-items";
import {
	ensureWeaponKitItems,
	fixWeaponKitPictures,
} from "../services/inventory/weapon-kit-items";
import { fixWeatherMachineText } from "../services/inventory/weather-machine-text";
import { adoptedPetsJob } from "./adopted-pets";
import { dropRanksJob } from "./drop-ranks";
import {
	playtimeLooksJob,
	revolverSlotJob,
	starredNameTagsJob,
	switchItemRulesJob,
	switchItemsOnJob,
} from "./inventory-once";
import { petBreedingJob } from "./pet-breeding";
import { petExpeditionsJob } from "./pet-expeditions";
import { petStadiumsJob } from "./pet-stadiums";
import { starterBlueprintsJob } from "./starter-blueprints";
import { defineJob, type Job } from "./types";

/**
 * The players' bank was retired (3 Dec 2026). Every minute (UTC): items that
 * still lie in the old bank, held by no game, go back to their owners'
 * inventories, up to 5000 per run, each with one item history entry. A moved
 * row is closed, so a repeated run changes nothing; rows the legacy import
 * adds later are picked up the same way. One small index read when there is
 * nothing to move.
 */
export const returnBankedItemsJob = defineJob({
	name: "return-banked-items",
	async run(ctx) {
		const returned = await returnBankedItems();
		if (returned > 0) {
			ctx.log("returned banked items to inventories", { returned });
		}
		return { returned };
	},
	schedule: "* * * * *",
});

/**
 * Trading card sets released after the legacy import (#350): every 10 minutes
 * (UTC), adds any card of a released set that the catalog is missing and brings
 * an existing card's name, rarity, description and art in line with its
 * definition (#1053), so a new or renamed set goes live with the API deploy.
 * One small indexed read when nothing differs.
 */
export const ensureCardSeriesJob = defineJob({
	name: "ensure-card-series",
	async run(ctx) {
		const changed = await ensureCardSeries();
		if (changed > 0) {
			ctx.log("added or updated trading cards in the catalog", { changed });
		}
		return { changed };
	},
	schedule: "*/10 * * * *",
});

/**
 * Shop items released after the legacy import (#928 Encore Ticket): every 10
 * minutes (UTC), adds any released item the catalog is missing once the game
 * contract knows its function, so the item goes on sale with the game deploy
 * that can deliver it. Nothing to do (no read at all) while no item is ready.
 * It also sets the area consumables' descriptions to 60 seconds (#896) and
 * swaps old type names at the start of item names for the new ones
 * ("Battle Call: X" -> "Battle Cry: X", #846). The meme sound items (#1267)
 * and the music items (#305) are added once their files are on FastDL. The
 * Lunar New Year red packet (#187) is added at once: it is never sold, only
 * given during the festival. The Double XP cheat code (#264) is added at price
 * 0 too, in no shop and no chest. The building titles (#1346), the Gravestone
 * Messages (#255), the Death Ragdolls (#1485), the Paint Cans (#1357), the
 * Say Sounds (#1697), the Entrance Themes and Spray Sounds (#303, #306), the
 * Mention Sounds (#2013), the
 * Round Start Music and Round Music (#305), the Backblings (#332), the Mini Hats (#1998), the custom
 * Taunts (#1696), the Title Resizer (#1676), the Naming and Description Tags
 * (#1358) and the AFK Sprites (#1435, two of them with a Supply Store offer)
 * and the Emotes with art of their own (#1837) are added at once,
 * and so are the website looks (#933), the text items, the shop titles (#932)
 * and the Weapon Repair and Reinforcement Kits (#1658, #1844). So are the
 * Titan+ only and limited items (#1811), the Buffering emote (#297) and the
 * prizes of The Hunt (#2027, never sold). The
 * Pet Egg and the pet foods (#1608) go on sale once, with the pets, and the
 * pet titles (#1949) come with them. Every music item gets its song's cover
 * once (#1736), and the Gift Stuffed Stocking opens like a chest; what nothing uses says so (#1766). The second "Name Tag: Chief" is retired once (#235),
 * and so are the consumables no live server can use (#3539).
 */
export const ensureReleasedItemsJob = defineJob({
	name: "ensure-released-items",
	async run(ctx) {
		const added =
			(await ensureReleasedItems()) +
			(await ensureMemeSoundItems()) +
			(await moveToLouderSounds()) +
			(await ensureMusicItems()) +
			(await ensureRedPacketItem()) +
			(await ensureDoubleXpItem()) +
			(await ensureBountyHeadItem()) +
			(await ensureBuildingTitleItems()) +
			(await ensurePetTitleItems()) +
			(await ensureGravestoneItems()) +
			(await ensureRagdollItems()) +
			(await ensurePaintCanItems()) +
			(await releasePetItems()) +
			(await ensureSaySoundItems()) +
			(await ensureEntranceSprayItems()) +
			(await ensureMentionSoundItems()) +
			(await ensureRoundMusicItems()) +
			(await ensureTimeCapsuleItem()) +
			(await ensureTitleResizerItem()) +
			(await ensureItemTagItems()) +
			(await ensureStrangeItems()) +
			(await ensureTauntItems()) +
			(await ensureAfkSpriteItems()) +
			(await ensureEmoteItems()) +
			(await ensureBackblingItems()) +
			(await ensureMiniHatItems()) +
			(await ensureSiteItems()) +
			(await ensureSpellItems()) +
			(await ensureTextItemStock()) +
			(await ensureShopTitleItems()) +
			(await ensureWeaponKitItems()) +
			(await ensureArtItems()) +
			(await ensureShopExclusives()) +
			(await ensureHuntPrizeItems()) +
			(await ensureHeadItems());
		if (added > 0) {
			ctx.log("added released items to the catalog", { added });
		}
		const durations = await fixAreaConsumableDurations();
		if (durations > 0) {
			ctx.log("set area consumable descriptions to 60 seconds", { durations });
		}
		const cashPacks = await fixCashPackText();
		if (cashPacks > 0) {
			ctx.log("set the MvM Cash Pack text to 500 credits", { cashPacks });
		}
		const pinatas = await fixPinataText();
		if (pinatas > 0) {
			ctx.log("set the Piñata text to its fixed total", { pinatas });
		}
		const legendEggs = await fixLegendEggTexts();
		if (legendEggs > 0) {
			ctx.log("set the Legend Egg texts to hatch at any time", { legendEggs });
		}
		const expPacks = await fixExpPackText();
		if (expPacks > 0) {
			ctx.log("added the level note to the EXP pack texts", { expPacks });
		}
		const megaHulks = await fixMegaHulkText();
		if (megaHulks > 0) {
			ctx.log("set the Mega Hulk text to last until death", { megaHulks });
		}
		const saxtonEggs = await fixSaxtonEggText();
		if (saxtonEggs > 0) {
			ctx.log("added MvM to the Saxton Hale Egg text", { saxtonEggs });
		}
		const consumableTexts = await fixConsumableTexts();
		if (consumableTexts > 0) {
			ctx.log("corrected the shop texts of consumables", { consumableTexts });
		}
		const weatherMachines = await fixWeatherMachineText();
		if (weatherMachines > 0) {
			ctx.log("added the themes to the Weather Machine text", {
				weatherMachines,
			});
		}
		const spectatorTags = await fixSpectatorTagText();
		if (spectatorTags > 0) {
			ctx.log("set the Spectator Tag texts to say *SPEC*", { spectatorTags });
		}
		const bubbles = await fixChatBubbleText();
		if (bubbles > 0) {
			ctx.log("set the Chat Bubble texts to leave out the chat", { bubbles });
		}
		const renamed = await renameOldTypePrefixes();
		if (renamed > 0) {
			ctx.log("renamed old type names in item names", { renamed });
		}
		const dated = await renameTitanChristmasItems();
		if (dated > 0) {
			ctx.log("added the year to the Titan Christmas items", { dated });
		}
		const cashNames = await renameCashPacks();
		const cashPictures = await fixCashPackPictures();
		if (cashNames + cashPictures > 0) {
			ctx.log("gave the bigger MvM Cash Packs their new names and pictures", {
				cashNames,
				cashPictures,
			});
		}
		const kitPictures = await fixWeaponKitPictures();
		if (kitPictures > 0) {
			ctx.log("gave the weapon kits their new pictures", { kitPictures });
		}
		const artists = await renameSongArtists();
		const covers = await setMusicCovers();
		if (artists + covers > 0) {
			ctx.log("corrected the artists or covers of music items", {
				artists,
				covers,
			});
		}
		const stockings = await openableStocking();
		if (stockings > 0) {
			ctx.log("made the Gift Stuffed Stocking open like a chest", {
				stockings,
			});
		}
		const unusable = await fixUnusableTexts();
		if (unusable > 0) {
			ctx.log("set the texts of items nothing uses", { unusable });
		}
		if (await retireDuplicateTagOnce()) {
			ctx.log("retired the second Name Tag: Chief");
		}
		const retired = await retireUnusableItemsOnce();
		return {
			added,
			cashNames,
			cashPacks,
			cashPictures,
			covers,
			dated,
			durations,
			kitPictures,
			megaHulks,
			pinatas,
			renamed,
			retired,
			spectatorTags,
			stockings,
			unusable,
		};
	},
	schedule: "*/10 * * * *",
});

/**
 * Gift badges (#1053): marks copies given before the gift origin was stored
 * (shop gifts, staff grants, Secret Santa, birthday gifts, giveaway prizes),
 * read off the item history. Runs until it finishes once (a marker in
 * `data_migrations`); after that every run is a single read.
 */
export const backfillItemOriginsJob = defineJob({
	name: "item-origin-backfill",
	async run(ctx) {
		const result = await backfillItemOrigins({ signal: ctx.signal });
		if (result) {
			ctx.log("marked given copies with their gift origin", { ...result });
		}
		return result ?? { done: true };
	},
	schedule: "41 * * * *",
});

/**
 * Gifts in the drops feed (#1061): writes the feed rows of the last 90 days'
 * gifts, giveaway prizes and staff grants, given before the feed showed
 * them, read off the item history. Runs until it finishes once (a marker in
 * `data_migrations`); after that every run is a single read.
 */
export const backfillGiftDropsJob = defineJob({
	name: "gift-drops-backfill",
	async run(ctx) {
		const result = await backfillGiftDrops({ signal: ctx.signal });
		if (result) {
			ctx.log("wrote the drops feed rows of earlier gifts", { ...result });
		}
		return result ?? { done: true };
	},
	schedule: "47 * * * *",
});

/**
 * Basket of Eggs and Stack of Chests gifts (#1106): the items a player handed
 * to others before they counted as gifts become the giver's gifts (history,
 * gift badge, drops feed), read off the found-items inbox. Every changed
 * document is backed up first. Runs until it finishes once (a marker in
 * `data_migrations`); after that every run is a single read.
 */
export const backfillBasketGiftsJob = defineJob({
	name: "basket-gift-backfill",
	async run(ctx) {
		const result = await backfillBasketGifts({ signal: ctx.signal });
		if (result) {
			ctx.log("made earlier egg and chest grants the giver's gifts", {
				...result,
			});
		}
		return result ?? { done: true };
	},
	schedule: "53 * * * *",
});

/**
 * Looks bought before they were items (#933) become inventory items, up to
 * 500 of each kind per run, each once. Nothing is left to do after that but
 * the odd purchase whose own conversion failed. Season items (#1506) and every
 * other earned look (#438) go the same way.
 */
export const itemiseSiteUnlocksJob = defineJob({
	name: "itemise-site-unlocks",
	async run(ctx) {
		const flair = await itemiseFlairUnlocks();
		const wardrobe = await itemiseWardrobeUnlocks();
		if (flair + wardrobe > 0) {
			ctx.log("turned looks into inventory items", { flair, wardrobe });
		}
		return { flair, wardrobe };
	},
	schedule: "*/5 * * * *",
});

/**
 * Pictures of weapons kept from MvM (#1598): every 10 minutes (UTC), a kept
 * weapon without one, made while the TF2 item data had no answer, gets TF2's
 * own icon. One small indexed read when every weapon has its picture.
 */
export const keptWeaponPicturesJob = defineJob({
	name: "kept-weapon-pictures",
	async run(ctx) {
		const result = await fillKeptWeaponPictures();
		if (result.missing > 0) {
			ctx.log("looked up missing pictures of kept weapons", { ...result });
		}
		return result;
	},
	schedule: "*/10 * * * *",
});

/**
 * How many players own each item (#1721), for the target of a Chemistry Set
 * that drops from a chest. A pass over every inventory, item by item, so it is
 * counted here and an opening only reads the last count. Every hour (UTC) and
 * at a deploy: nothing but one small read while the count is under 6 hours old.
 */
export const countItemOwnersJob = defineJob({
	name: "count-item-owners",
	async run(ctx) {
		const items = await countItemOwners(new Date(), ctx.signal);
		if (items !== null) {
			ctx.log("counted the owners of every item", { items });
		}
		return { items };
	},
	runOnStart: true,
	schedule: "23 * * * *",
	timeoutMs: 15 * 60_000,
});

/**
 * Search names (#1744): every item search looks at the stored `searchName`,
 * "QUALITY NAME" without colour codes. At a deploy and every hour (UTC), the
 * items whose stored one is not what the rule makes of their name and rarity
 * get it: the multi-colour name tags saved under an older rule, and any item
 * a script or an import changed around the hook that sets it. One read of the
 * catalog's names when nothing is out of date.
 */
export const fixItemSearchNamesJob = defineJob({
	name: "fix-item-search-names",
	async run(ctx) {
		const changed = await fixItemSearchNames();
		if (changed > 0) {
			ctx.log("corrected the search names of items", { changed });
		}
		return { changed };
	},
	runOnStart: true,
	schedule: "17 * * * *",
});

/**
 * Themes as sets (#1850): the pieces of a theme became items of their own. At
 * a deploy and every 5 minutes (UTC), whoever holds a theme copy from before
 * gets its five pieces, once per copy; a copy that was listed or offered then
 * gives them to whoever has it after. A theme new in the catalogue gets its
 * bundle in the shop. A few small reads when there is nothing to do.
 */
export const themeSetsJob = defineJob({
	name: "theme-sets",
	async run(ctx) {
		const report = await giveThemePieces();
		const bundles = await ensureThemeBundles();
		if (bundles > 0) {
			invalidateItemCaches();
		}
		if (report.given > 0 || bundles > 0) {
			ctx.log("gave theme copies their pieces", { ...report, bundles });
		}
		return { ...report, bundles };
	},
	runOnStart: true,
	schedule: "*/5 * * * *",
});

export const inventoryJobs: Job[] = [
	returnBankedItemsJob,
	ensureCardSeriesJob,
	ensureReleasedItemsJob,
	keptWeaponPicturesJob,
	itemiseSiteUnlocksJob,
	backfillItemOriginsJob,
	backfillGiftDropsJob,
	backfillBasketGiftsJob,
	dropRanksJob,
	countItemOwnersJob,
	fixItemSearchNamesJob,
	switchItemRulesJob,
	switchItemsOnJob,
	playtimeLooksJob,
	starterBlueprintsJob,
	adoptedPetsJob,
	petBreedingJob,
	petExpeditionsJob,
	petStadiumsJob,
	revolverSlotJob,
	starredNameTagsJob,
	themeSetsJob,
];
