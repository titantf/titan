"use client";

import {
	CHEMISTRY_RARITIES,
	CHEMISTRY_RULES,
	oneIn,
} from "@hype/contracts/chemistry-rules";
// What a chest can give, before it is opened (#125). The list comes from
// GET /api/inventory/chests/contents/:id, which builds it from the same pool
// the opening draws from.
import type {
	ChestContents,
	ChestContentsPool,
	ChestEggOdds,
	ChestRandomWeapon,
} from "@hype/contracts/chest-contents";
import type { ChestKind, ItemDef } from "@hype/contracts/inventory";
import { PAINTABLE_WORDS } from "@hype/contracts/item-paint";
import { canBeShiny, SHINY_ODDS_TEXT } from "@hype/contracts/shiny";
import { TIME_CAPSULE_FUNCTION } from "@hype/contracts/time-capsule";
import { unusualTypeWords } from "@hype/contracts/unusual-effects";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { PackageSearchIcon } from "lucide-react";
import { useState } from "react";
import { WinningsNote } from "@/components/arcade/winnings-note";
import { WindowList } from "@/components/core/window-list";
import { shownItem } from "@/components/items/preview/preview-from";
import { RewardItem } from "@/components/items/reward-item";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { useT } from "@/i18n/provider";
import { type Translate, translate } from "@/i18n/translate";
import { api } from "@/lib/api-client";
import { formatDayUtc } from "@/lib/format";
import { qualityTextColor } from "@/lib/name-color";
import { chestLabel } from "./chest-label";

/** Chests whose contents the server can list ("Chest", "Chest_<season>"). */
const CHEST_FN_RE = /^Chest(_|$)/;

export const hasChestContents = (fn: string | null | undefined): boolean =>
	CHEST_FN_RE.test(fn ?? "");

const chance = new Intl.NumberFormat("en", { maximumSignificantDigits: 2 });

/** "3%", "0.032%": chance in percent of one roll. */
export function formatChance(pct: number): string {
	return `${chance.format(pct)}%`;
}

function useChestContents(itemId: string) {
	return useQuery({
		queryFn: () =>
			api.get<ChestContents>(`/api/inventory/chests/contents/${itemId}`),
		queryKey: ["chest-contents", itemId],
		staleTime: 5 * 60_000,
	});
}

function poolTitle(pool: ChestContentsPool, t: Translate): string {
	const count =
		pool.total === 1
			? t("{count} item", { count: pool.total })
			: t("{count} items", { count: pool.total });
	if (pool.kind === "upgrade") {
		return `${t("{chance} chance of the next rarity", { chance: formatChance(pool.chancePct) })} · ${count}`;
	}
	return pool.chancePct === 100
		? count
		: `${formatChance(pool.chancePct)} · ${count}`;
}

/** One item a chest can give, with its rarity and its chance. */
function ItemRow({ chancePct, item }: { chancePct: number; item: ItemDef }) {
	return (
		<li className="flex items-center gap-2 px-3 py-1.5 text-sm">
			<RewardItem
				className="flex-1 gap-2"
				item={shownItem(item)}
				size={32}
				wrap
			/>
			<span
				className="shrink-0 text-xs"
				style={{ color: qualityTextColor(item.quality) }}
			>
				{item.quality}
			</span>
			<span className="w-14 shrink-0 text-right text-muted-foreground text-xs tabular-nums">
				{formatChance(chancePct)}
			</span>
		</li>
	);
}

function PoolList({ pool }: { pool: ChestContentsPool }) {
	const t = useT();
	const each = pool.total > 0 ? pool.chancePct / pool.total : 0;
	return (
		<div className="space-y-1.5">
			<p className="font-medium text-muted-foreground text-xs">
				{poolTitle(pool, t)}
			</p>
			{pool.items.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					{t("No items right now.")}
				</p>
			) : (
				<WindowList
					className="rounded-lg bg-muted py-1 md:max-h-56"
					count={pool.items.length}
				>
					{pool.items.map((item) => (
						<ItemRow chancePct={each} item={item} key={item.itemId} />
					))}
				</WindowList>
			)}
			{pool.items.length < pool.total ? (
				<p className="text-muted-foreground text-xs">
					{t("Showing {count} of {total}.", {
						count: pool.items.length,
						total: pool.total,
					})}
				</p>
			) : null}
		</div>
	);
}

const TIER_NAMES: Record<ChestRandomWeapon["tiers"][number]["tier"], string> = {
	base: "Base weapon",
	exotic: "Exotic weapon",
	mythic: "Mythic weapon",
};

/** "1 to 2 good stats", "4 good stats". */
export function goodStatsText(
	{ max, min }: { max: number; min: number },
	t: Translate = (text, values) => translate({}, text, values)
): string {
	if (min !== max) {
		return t("{min} to {max} good stats", { max, min });
	}
	return max === 1
		? t("{count} good stat", { count: max })
		: t("{count} good stats", { count: max });
}

function StatNames({
	stats,
	title,
}: {
	stats: readonly { key: string; text: string }[];
	title: string;
}) {
	return stats.length > 0 ? (
		<div>
			<p className="font-medium text-xs">{title}</p>
			<ul className="mt-0.5 text-muted-foreground text-xs">
				{stats.map(({ key, text }) => (
					<li key={key}>{text}</li>
				))}
			</ul>
		</div>
	) : null;
}

/** The weapons with random stats of a general chest: chance, tiers and stats (#1838). */
export function RandomWeaponOdds({ odds }: { odds: ChestRandomWeapon }) {
	const t = useT();
	const good = odds.stats.filter((stat) => stat.good && !stat.special);
	const special = odds.stats.filter((stat) => stat.special);
	const bad = odds.stats.filter((stat) => !stat.good);
	return (
		<div className="space-y-1.5">
			<p className="font-medium text-muted-foreground text-xs">
				{t("{chance} chance of a weapon with random stats", {
					chance: formatChance(odds.chancePct),
				})}
			</p>
			<div className="rounded-lg bg-muted py-1">
				<ul>
					{odds.tiers.map(({ chancePct, goodStats, tier }) => (
						<li
							className="flex items-center gap-2 px-3 py-1.5 text-sm"
							key={tier}
						>
							<span className="min-w-0 flex-1">
								{t(TIER_NAMES[tier])}
								<span className="block text-muted-foreground text-xs">
									{tier === "exotic"
										? t("{stats}, one of them special", {
												stats: goodStatsText(goodStats, t),
											})
										: goodStatsText(goodStats, t)}
								</span>
							</span>
							<span className="shrink-0 text-right text-muted-foreground text-xs tabular-nums">
								{formatChance((odds.chancePct * chancePct) / 100)}
							</span>
						</li>
					))}
				</ul>
				<details className="px-3 py-1.5 text-sm">
					<summary className="cursor-pointer">{t("Possible stats")}</summary>
					<div className="mt-1.5 space-y-2 md:max-h-56 md:overflow-y-auto">
						<StatNames stats={good} title={t("Good")} />
						<StatNames stats={special} title={t("Special, Exotic only")} />
						<StatNames stats={bad} title={t("Bad")} />
						<StatNames
							stats={(odds.robots ?? []).map((name) => ({
								key: name,
								text: name,
							}))}
							title={t("Robots, Mythic and Exotic only")}
						/>
					</div>
				</details>
			</div>
			<p className="text-muted-foreground text-xs">
				{t(
					"Any of {count} TF2 weapons, with stats that fit it. {chance} also have one bad stat.",
					{ count: odds.weapons, chance: formatChance(odds.badChancePct) }
				)}{" "}
				{t(
					"A Mythic weapon also gives you a robot's stats while you hold it. An Exotic one turns you into that robot."
				)}
			</p>
		</div>
	);
}

/** The Pet Eggs of a plain rarity chest, and which chests have none (#3609). */
export function EggOdds({ odds }: { odds: ChestEggOdds }) {
	const t = useT();
	return (
		<div className="space-y-1.5">
			<p className="font-medium text-muted-foreground text-xs">
				{t("{chance} chance of a Pet Egg", {
					chance: formatChance(odds.chancePct),
				})}
			</p>
			<ul className="rounded-lg bg-muted py-1">
				{odds.eggs.map(({ chancePct, item }) => (
					<ItemRow chancePct={chancePct} item={item} key={item.itemId} />
				))}
			</ul>
			<p className="text-muted-foreground text-xs">
				{t(
					"Chests made before {date} give no egg and keep their old chances.",
					{ date: formatDayUtc(odds.since.slice(0, 10)) }
				)}
			</p>
		</div>
	);
}

/** "Holy 1 in 200, Divine 1 in 1,000, …": the bonus Chemistry Set, most likely first. */
const BONUS_SET_ODDS = CHEMISTRY_RARITIES.map(
	(rarity) => `${rarity} ${oneIn(CHEMISTRY_RULES.chestDrop.perMillion[rarity])}`
).join(", ");

/** How many items this chest gives, what a Golden Key does, and its bonus (#2421, #2423). */
export function ChestRule({
	chest,
}: {
	chest: Pick<ItemDef, "function" | "quality">;
}) {
	const t = useT();
	const bonusSet =
		chest.function === "Chest" &&
		chest.quality === CHEMISTRY_RULES.chestDrop.chestQuality;
	return (
		<>
			<p className="text-muted-foreground text-xs">
				{chest.function === TIME_CAPSULE_FUNCTION
					? t(
							"Two items per capsule, each rolled on its own; every item in a group is equally likely. A capsule uses no Golden Key."
						)
					: t(
							"One item per chest; every item in a group is equally likely. A Golden Key rolls twice and keeps the better item."
						)}
			</p>
			{bonusSet ? (
				<p className="text-muted-foreground text-xs">
					{t("It can also give a Chemistry Set on top: {odds}.", {
						odds: BONUS_SET_ODDS,
					})}
				</p>
			) : null}
		</>
	);
}

/**
 * The possible drops of the chest `itemId`, with rarity and chance. `titled`
 * is off where the page has a heading of its own.
 */
export function ChestContentsPanel({
	itemId,
	titled = true,
}: {
	itemId: string;
	titled?: boolean;
}) {
	const t = useT();
	const contents = useChestContents(itemId);
	if (contents.isPending) {
		// As tall as the first list, so the window does not grow under a finger.
		return (
			<div className="space-y-3">
				{titled ? <Skeleton className="h-4 w-32" /> : null}
				<Skeleton className="h-3 w-48" />
				<Skeleton className="h-92 w-full rounded-lg md:h-56" />
			</div>
		);
	}
	if (!contents.data) {
		return contents.error ? (
			<p className="text-muted-foreground text-sm">
				{t("Couldn't load what this chest can give.")}
			</p>
		) : null;
	}
	return (
		<section aria-label={t("Possible contents")} className="min-w-0 space-y-3">
			{titled ? (
				<h3 className="font-medium text-sm">{t("Possible contents")}</h3>
			) : null}
			{contents.data.randomWeapon ? (
				<RandomWeaponOdds odds={contents.data.randomWeapon} />
			) : null}
			{contents.data.eggs ? <EggOdds odds={contents.data.eggs} /> : null}
			{contents.data.pools.map((pool) => (
				<PoolList key={pool.kind} pool={pool} />
			))}
			<ChestRule chest={contents.data.chest} />
			{contents.data.unusual ? (
				<p className="text-muted-foreground text-xs">
					A {unusualTypeWords()} has a{" "}
					<span className="font-medium text-foreground">
						{formatChance(contents.data.unusual.chancePct)} chance
					</span>{" "}
					to come out Unusual, with one of {contents.data.unusual.effects}{" "}
					effects.
				</p>
			) : null}
			{contents.data.paintedChancePct ? (
				<PaintedOdds chancePct={contents.data.paintedChancePct} />
			) : null}
			{canGiveShiny(contents.data) ? (
				<p className="text-muted-foreground text-xs">
					An item you keep, so not one you use up, has a{" "}
					<span className="font-medium text-foreground">
						{SHINY_ODDS_TEXT} chance
					</span>{" "}
					to come out Shiny. That only changes how it looks.
				</p>
			) : null}
			<WinningsNote className="text-xs" />
		</section>
	);
}

/** The chance of a paintable item to come out painted (#309). */
export function PaintedOdds({ chancePct }: { chancePct: number }) {
	return (
		<p className="text-muted-foreground text-xs">
			A {PAINTABLE_WORDS} has a{" "}
			<span className="font-medium text-foreground">
				{formatChance(chancePct)} chance
			</span>{" "}
			to come out painted in a random colour. The Shop never sells a painted
			item.
		</p>
	);
}

/** The chest can give something that may come out Shiny (#313). */
const canGiveShiny = ({ pools, randomWeapon }: ChestContents): boolean =>
	Boolean(randomWeapon) ||
	pools.some((pool) => pool.items.some(({ type }) => canBeShiny(type)));

/** "What's inside" for each kind of chest the player holds. */
export function ChestKindsBar({ kinds }: { kinds: ChestKind[] }) {
	const t = useT();
	const [open, setOpen] = useState<ChestKind | null>(null);
	const listed = kinds.filter((kind) => hasChestContents(kind.function));
	if (listed.length === 0) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center gap-2">
			<span className="text-muted-foreground text-sm">
				{t("What's inside:")}
			</span>
			{listed.map((chest) => (
				<Button
					key={chest.itemId}
					onClick={() => setOpen(chest)}
					size="sm"
					type="button"
					variant="outline"
				>
					<PackageSearchIcon />
					<span style={{ color: qualityTextColor(chest.quality) }}>
						<ColouredText text={chestLabel(chest)} />
					</span>
				</Button>
			))}
			<Dialog
				onOpenChange={(next) => (next ? null : setOpen(null))}
				open={open !== null}
			>
				<DialogContent className="sm:max-w-lg">
					{open ? (
						<>
							<DialogHeader>
								<DialogTitle style={{ color: qualityTextColor(open.quality) }}>
									<ColouredText text={chestLabel(open)} />
								</DialogTitle>
								<DialogDescription>
									{t("What this chest can give, before you open it.")}
								</DialogDescription>
							</DialogHeader>
							<ChestContentsPanel itemId={open.itemId} />
						</>
					) : null}
				</DialogContent>
			</Dialog>
		</div>
	);
}
