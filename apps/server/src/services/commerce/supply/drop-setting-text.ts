// What a refused save of the daily drop says of a setting that somebody else
// changed (#5850): "Rare units is now 4".
import { nowText } from "../../../lib/unseen-changes";

/** The settings of the drop as the form names them. */
const LABELS: Record<string, string> = {
	enabled: "The daily drop",
	markupPercent: "Markup on the market price",
	maxCount: "Most items",
	minCount: "Fewest items",
	perPlayerLimit: "Per player",
};

const RARITY_LABELS: Record<string, string> = {
	deliveryDays: "delivery days",
	floorPrice: "floor price",
	gemFloor: "gem floor",
	stock: "units",
	weight: "weight",
};

function labelOf(path: string): string {
	const [group, quality, key = ""] = path.split(".");
	return group === "rarities"
		? `${quality} ${RARITY_LABELS[key] ?? key}`
		: (LABELS[path] ?? path);
}

function valueText(path: string, value: unknown): string {
	if (typeof value === "boolean") {
		return value ? "on" : "off";
	}
	if (value === null) {
		return "none";
	}
	if (path.endsWith(".floorPrice")) {
		return `$${(Number(value) / 100).toFixed(2)}`;
	}
	return path === "markupPercent" ? `${value}%` : String(value);
}

/** `path`: "maxCount", "rarities.Rare.stock". */
export const dropSettingNow = (path: string, value: unknown): string =>
	nowText(labelOf(path), valueText(path, value));
