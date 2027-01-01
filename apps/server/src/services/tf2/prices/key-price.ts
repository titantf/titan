// What a key trades for in metal on backpack.tf (#844), from the key's own row
// in tf2_item_prices. Without a fresh row there is no price here: the shop's
// (./item-prices.ts) is not what players trade at. This only reads the row and
// keeps it in line: the tf2-item-prices job asks backpack.tf.

import type { KeyPrice } from "@hype/contracts/tf2-trading/key-price";

import { tradingDeps } from "../trading/live-deps";
import { KEY, listedPrice } from "./item-prices";

const SOURCE = {
	name: "backpack.tf",
	url: "https://backpack.tf/stats/Unique/Mann%20Co.%20Supply%20Crate%20Key/Tradable/Craftable",
};

export async function keyPrice(): Promise<KeyPrice> {
	const catalog = await tradingDeps().catalog();
	const price = await listedPrice(catalog, { defindex: KEY });
	return { key: price, source: SOURCE };
}
