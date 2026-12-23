// Work package: inventory — extra scheduled jobs owned by this package (append here).
import { ensureBountyHeadItem } from "../services/bounty-heads/item";
import { giveMissedSeasonRewards } from "../services/flair/season";
import { fillKeptWeaponPictures } from "../services/game/items/weapon-pictures";
import { returnBankedItems } from "../services/inventory";
import { backfillBasketGifts } from "../services/inventory/basket-gift-backfill";
import { ensureBuildingTitleItems } from "../services/inventory/building-title-items";
import { ensureCardSeries } from "../services/inventory/card-series";
import { fixCashPackText } from "../services/inventory/cash-packs";
import { fixAreaConsumableDurations } from "../services/inventory/consumable-durations";
import { backfillGiftDrops } from "../services/inventory/gift-drops-backfill";
import { ensureGravestoneItems } from "../services/inventory/gravestone-items";
import {
	renameOldTypePrefixes,
	renameTitanChristmasItems,
} from "../services/inventory/item-name-prefixes";
import { backfillItemOrigins } from "../services/inventory/item-origin-backfill";
import { ensureMemeSoundItems } from "../services/inventory/meme-sounds";
import { ensureMusicItems } from "../services/inventory/music-items";
import { ensurePaintCanItems } from "../services/inventory/paint-items";
import { ensureRagdollItems } from "../services/inventory/ragdoll-items";
import { ensureRedPacketItem } from "../services/inventory/red-packet";
import { ensureReleasedItems } from "../services/inventory/released-items";
import { ensureSiteItems } from "../services/inventory/site-items";
import {
	itemiseFlairUnlocks,
	itemiseWardrobeUnlocks,
} from "../services/inventory/site-unlocks";
import {
	ensureTextItemStock,
	fixSpectatorTagText,
} from "../services/inventory/text-item-stock";
import { ensureShopTitleItems } from "../services/inventory/title-shop-items";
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
 * given during the festival. The building titles (#1346), the Gravestone
 * Messages (#255), the Death Ragdolls (#1485) and the Paint Cans (#1357) are
 * added at once, and so are the website looks (#933), the text items and the
 * shop titles (#932).
 */
export const ensureReleasedItemsJob = defineJob({
	name: "ensure-released-items",
	async run(ctx) {
		const added =
			(await ensureReleasedItems()) +
			(await ensureMemeSoundItems()) +
			(await ensureMusicItems()) +
			(await ensureRedPacketItem()) +
			(await ensureBountyHeadItem()) +
			(await ensureBuildingTitleItems()) +
			(await ensureGravestoneItems()) +
			(await ensureRagdollItems()) +
			(await ensurePaintCanItems()) +
			(await ensureSiteItems()) +
			(await ensureTextItemStock()) +
			(await ensureShopTitleItems());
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
		const spectatorTags = await fixSpectatorTagText();
		if (spectatorTags > 0) {
			ctx.log("set the Spectator Tag texts to say *SPEC*", { spectatorTags });
		}
		const renamed = await renameOldTypePrefixes();
		if (renamed > 0) {
			ctx.log("renamed old type names in item names", { renamed });
		}
		const dated = await renameTitanChristmasItems();
		if (dated > 0) {
			ctx.log("added the year to the Titan Christmas items", { dated });
		}
		return { added, cashPacks, dated, durations, renamed, spectatorTags };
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
 * the odd purchase whose own conversion failed. Season items (#1506) go the
 * same way, first unlocked for players who earned one and were missed.
 */
export const itemiseSiteUnlocksJob = defineJob({
	name: "itemise-site-unlocks",
	async run(ctx) {
		const missed = await giveMissedSeasonRewards();
		const flair = await itemiseFlairUnlocks();
		const wardrobe = await itemiseWardrobeUnlocks();
		if (missed + flair + wardrobe > 0) {
			ctx.log("turned looks into inventory items", { flair, missed, wardrobe });
		}
		return { flair, missed, wardrobe };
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

export const inventoryJobs: Job[] = [
	returnBankedItemsJob,
	ensureCardSeriesJob,
	ensureReleasedItemsJob,
	keptWeaponPicturesJob,
	itemiseSiteUnlocksJob,
	backfillItemOriginsJob,
	backfillGiftDropsJob,
	backfillBasketGiftsJob,
];
