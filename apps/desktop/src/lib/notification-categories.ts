import {
	ArrowLeftRightIcon,
	DicesIcon,
	GiftIcon,
	HeartIcon,
	LifeBuoyIcon,
	type LucideIcon,
	MegaphoneIcon,
	MessagesSquareIcon,
	ShoppingBagIcon,
	StoreIcon,
	UsersIcon,
} from "lucide-react";
import type { CSSProperties } from "react";

// The website's notification categories (apps/web/src/components/core/
// notification-categories.ts): name, icon and the hue of the coloured tile each
// one wears, so a notification looks the same in the launcher as on titan.tf.

const CATEGORY: Record<
	string,
	{ hue: number; icon: LucideIcon; label: string }
> = {
	activity: { hue: 12, icon: HeartIcon, label: "Activity" },
	casino: { hue: 330, icon: DicesIcon, label: "Arcade" },
	forum: { hue: 262, icon: MessagesSquareIcon, label: "Forum" },
	items: { hue: 88, icon: GiftIcon, label: "Items" },
	market: { hue: 60, icon: StoreIcon, label: "Market" },
	store: { hue: 35, icon: ShoppingBagIcon, label: "Store" },
	support: { hue: 185, icon: LifeBuoyIcon, label: "Support" },
	system: { hue: 222, icon: MegaphoneIcon, label: "Titan" },
	team: { hue: 295, icon: UsersIcon, label: "Team" },
	trading: { hue: 150, icon: ArrowLeftRightIcon, label: "Trading" },
};

export const CATEGORY_ORDER = [
	"trading",
	"market",
	"items",
	"forum",
	"activity",
	"casino",
	"store",
	"team",
	"support",
	"system",
] as const;

export const categoryOf = (key: string) =>
	CATEGORY[key] ?? { hue: 222, icon: MegaphoneIcon, label: "Titan" };

/** Coloured tile behind an icon; the hue comes from `--tile-h`. */
export const TILE =
	"flex shrink-0 items-center justify-center bg-[oklch(0.72_0.15_var(--tile-h)/0.17)] text-[oklch(0.52_0.17_var(--tile-h))] dark:bg-[oklch(0.72_0.15_var(--tile-h)/0.2)] dark:text-[oklch(0.84_0.13_var(--tile-h))]";

export const tileStyle = (hue: number) =>
	({ "--tile-h": hue }) as CSSProperties;

/** A count as a badge shows it. */
export const formatCount = (n: number) => (n > 99 ? "99+" : String(n));
