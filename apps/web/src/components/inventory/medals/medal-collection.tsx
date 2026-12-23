"use client";

import { MEDAL_RARITIES, medalRarity } from "@hype/contracts/medal-rarity";
import { OptionSelect } from "@hype/ui/components/option-select";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon } from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { formatNumber } from "@/lib/format";

import {
	type Medal,
	type MedalGroup,
	type MedalSources,
	medalCollection,
} from "./medal-catalog";
import { MedalArt3D } from "./medal-model";
import {
	isMedalOrder,
	isMedalRarity,
	MEDAL_ORDERS,
	type MedalOrder,
	orderMedals,
} from "./medal-order";
import { MedalRarityMark } from "./medal-rarity-mark";
import { MedalViewer } from "./medal-viewer";

type Show = "all" | "earned" | "locked";

const SHOWS: { label: string; value: Show }[] = [
	{ label: "All", value: "all" },
	{ label: "Earned", value: "earned" },
	{ label: "Not earned", value: "locked" },
];

const isShow = (value: unknown): value is Show =>
	value === "all" || value === "earned" || value === "locked";

const RARITY_OPTIONS = [
	{ label: "Any rarity", value: "" },
	...MEDAL_RARITIES.map((quality) => ({
		label: quality as string,
		value: quality as string,
	})),
];

/** Why the page shows no medal. */
function emptyText(show: Show, rarity: string): string {
	const kind = rarity ? `${rarity} medal` : "medal";
	return show === "earned"
		? `No ${kind}s earned yet. Play, level up and finish seasons to earn them.`
		: `Every ${kind} is earned.`;
}

/** The tile's picture size (px). */
const TILE = 96;

/**
 * The medal collection: every badge and medal, family by family, earned ones
 * in full colour with a tick, the rest dimmed with a lock and how to get them.
 * Tiles on screen turn their 2D badge into the 3D model; a tile opens the
 * medal big (ramka on a desktop, a half-screen sheet on a phone). The filters,
 * the order and the open medal live in the address, so Back and a reload keep
 * them.
 */
export function MedalCollection({ sources }: { sources: MedalSources }) {
	const families = useMemo(() => medalCollection(sources), [sources]);
	const params = useSearchParams();
	const router = useRouter();
	const pathname = usePathname();
	const showParam = params.get("show");
	const show: Show = isShow(showParam) ? showParam : "all";
	const rarityParam = params.get("rarity");
	const rarity = isMedalRarity(rarityParam) ? rarityParam : "";
	const orderParam = params.get("sort");
	const order: MedalOrder = isMedalOrder(orderParam) ? orderParam : "family";
	const groups = useMemo(() => orderMedals(families, order), [families, order]);
	const openId = params.get("medal");
	// Opening a medal adds a history entry, so Back closes it; a medal that
	// was already in the address on arrival closes without leaving the page.
	const pushed = useRef<boolean>(false);

	const all = useMemo(() => groups.flatMap((g) => g.medals), [groups]);
	const earned = all.filter((m) => m.earned).length;

	const setParam = useCallback(
		(name: string, value: string | null, push = false) => {
			const next = new URLSearchParams(params.toString());
			if (value === null) {
				next.delete(name);
			} else {
				next.set(name, value);
			}
			const query = next.toString();
			const href = (query ? `${pathname}?${query}` : pathname) as Route;
			if (push) {
				router.push(href, { scroll: false });
			} else {
				router.replace(href, { scroll: false });
			}
		},
		[params, pathname, router]
	);

	const visible = (m: Medal) =>
		(show === "all" || (show === "earned" ? m.earned : !m.earned)) &&
		(rarity === "" || medalRarity(m.id) === rarity);
	const shown = groups
		.map((g) => ({ ...g, medals: g.medals.filter(visible) }))
		.filter((g) => g.medals.length > 0);
	const viewable = shown.flatMap((g) => g.medals);
	const open = all.find((m) => m.id === openId) ?? null;

	return (
		<PageContainer>
			<PageHeader
				description={`${formatNumber(earned)} of ${formatNumber(all.length)} earned. Every badge and medal Titan gives, in 3D.`}
				title="Medals"
			/>
			<div className="mb-6 flex flex-wrap items-center gap-2">
				<ToggleGroup
					aria-label="Show"
					onValueChange={(value) => {
						if (isShow(value[0])) {
							setParam("show", value[0] === "all" ? null : value[0]);
						}
					}}
					size="sm"
					value={[show]}
					variant="outline"
				>
					{SHOWS.map((s) => (
						<ToggleGroupItem
							className="aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand"
							key={s.value}
							value={s.value}
						>
							{s.label}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
				<OptionSelect
					aria-label="Rarity"
					className="w-36"
					onValueChange={(value) => setParam("rarity", value || null)}
					options={RARITY_OPTIONS}
					value={rarity}
				/>
				<OptionSelect
					aria-label="Sort medals"
					className="w-36"
					onValueChange={(value) =>
						setParam("sort", value === "family" ? null : value)
					}
					options={MEDAL_ORDERS}
					value={order}
				/>
			</div>

			{shown.length === 0 ? (
				<p className="rounded-lg bg-tint p-8 text-center text-muted-foreground text-sm">
					{emptyText(show, rarity)}
				</p>
			) : (
				<div className="space-y-10">
					{shown.map((g) => (
						<MedalSection
							group={g}
							key={`${g.family}-${g.title}`}
							onOpen={(m) => {
								pushed.current = true;
								setParam("medal", m.id, true);
							}}
							total={groups.find((x) => x.title === g.title)}
						/>
					))}
				</div>
			)}

			<MedalViewer
				medal={open}
				medals={viewable.some((m) => m.id === open?.id) ? viewable : all}
				onClose={() => {
					if (pushed.current) {
						pushed.current = false;
						router.back();
					} else {
						setParam("medal", null);
					}
				}}
				onSelect={(m) => setParam("medal", m.id)}
			/>
		</PageContainer>
	);
}

function MedalSection({
	group,
	total,
	onOpen,
}: {
	group: MedalGroup;
	/** The whole group, before the filter, for its count. */
	total: MedalGroup | undefined;
	onOpen: (medal: Medal) => void;
}) {
	const id = `medals-${group.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
	return (
		<section aria-labelledby={id} className="space-y-3">
			<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h2 className="font-bold text-lg" id={id}>
					{group.title}
				</h2>
				<span className="text-muted-foreground text-sm tabular-nums">
					{formatNumber(total?.earned ?? group.earned)} of{" "}
					{formatNumber(total?.medals.length ?? group.medals.length)}
				</span>
			</div>
			<p className="text-muted-foreground text-sm">{group.note}</p>
			<ul className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2 sm:gap-3">
				{group.medals.map((m) => (
					<li key={m.id}>
						<MedalTile medal={m} onOpen={() => onOpen(m)} />
					</li>
				))}
			</ul>
		</section>
	);
}

function MedalTile({ medal, onOpen }: { medal: Medal; onOpen: () => void }) {
	return (
		<button
			aria-label={`${medal.name}, ${medalRarity(medal.id)}, ${medal.earned ? "earned" : `not earned. ${medal.how}`}`}
			className={cn(
				"group/medal relative flex h-full w-full flex-col items-center gap-2 rounded-xl p-2 pt-3 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
				medal.earned
					? "bg-card hover:bg-muted/60"
					: "bg-muted/30 hover:bg-muted/60"
			)}
			data-earned={medal.earned ? "" : undefined}
			onClick={onOpen}
			type="button"
		>
			<span
				className={cn(
					"absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full",
					medal.earned
						? "bg-emerald-600 text-white dark:bg-emerald-500"
						: "bg-muted text-muted-foreground"
				)}
			>
				{medal.earned ? (
					<CheckIcon aria-hidden="true" className="size-3.5" />
				) : (
					<LockIcon aria-hidden="true" className="size-3" />
				)}
			</span>
			<span
				className={cn(
					"flex items-center justify-center",
					!medal.earned && "opacity-45 grayscale"
				)}
				style={{ height: TILE, width: TILE }}
			>
				<MedalArt3D art={medal.art} calm size={TILE - 16} />
			</span>
			<span className="line-clamp-2 font-medium text-xs leading-tight">
				{medal.name}
			</span>
			<MedalRarityMark className="text-[11px]" id={medal.id} />
			{/* Earned: the tick says so. Not earned: how to earn it. */}
			<span
				className={cn(
					"line-clamp-3 text-[11px] leading-tight",
					medal.earned
						? "font-semibold text-emerald-700 dark:text-emerald-400"
						: "text-muted-foreground"
				)}
			>
				{medal.earned ? "Earned" : medal.how}
			</span>
		</button>
	);
}
