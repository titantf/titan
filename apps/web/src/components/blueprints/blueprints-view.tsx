"use client";

import { limitLeft } from "@hype/contracts/blueprint-rules";
import {
	BLUEPRINT_CATEGORIES,
	type Blueprint,
	type BlueprintCategory,
	type CraftingState,
} from "@hype/contracts/blueprints";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Switch } from "@hype/ui/components/switch";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { cn } from "@hype/ui/lib/utils";
import { useId, useMemo } from "react";

import { FilterChip } from "@/components/site/filter-chip";
import { PageContainer } from "@/components/site/page-header";
import { PhoneFilters } from "@/components/site/phone-filters";
import { SectionTabs } from "@/components/site/section-tabs";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { ITEM_QUALITIES, qualityColor } from "@/lib/items";

import { BlueprintCard, type BlueprintStatus } from "./blueprint-card";
import { BLUEPRINT_LIST, usableFilters } from "./blueprint-list";
import { CraftHistory } from "./craft-history";
import { CraftingRules } from "./crafting-rules";
import { craftableTimes, needsOf } from "./fill";
import { CATEGORY_LABEL, outputQuality, takesWeapons } from "./labels";
import { blueprintItemOf, ownedBlueprints, ownedFirst } from "./owned";
import "@/blueprints.css";

/** The big number of the header: recipes, and how many are ready. */
function Stat({ value, label }: { value: number; label: string }) {
	return (
		<div>
			<p className="font-display font-extrabold text-4xl tabular-nums leading-none">
				{value}
			</p>
			<p className="bp-label mt-1.5">{label}</p>
		</div>
	);
}

interface FilterProps {
	categories: readonly BlueprintCategory[];
	category: BlueprintCategory | "all";
	onCategory: (next: BlueprintCategory | "all") => void;
	onlyReady: boolean;
	onOnlyReady: (next: boolean) => void;
	onQuality: (next: string) => void;
	qualities: readonly string[];
	quality: string;
	signedIn: boolean;
	stack?: boolean;
}

/**
 * The category, the output quality and (signed in) "I can craft this now". A
 * filter with one choice is not there. `stack` lays them out for the phone's
 * filter sheet.
 */
function BlueprintFilters({
	categories,
	category,
	onCategory,
	quality,
	qualities,
	onQuality,
	onlyReady,
	onOnlyReady,
	signedIn,
	stack = false,
}: FilterProps) {
	const readyId = useId();
	return (
		<div
			className={cn(
				"flex flex-wrap gap-x-4 gap-y-3",
				stack ? "flex-col items-start" : "items-center"
			)}
		>
			{categories.length > 1 ? (
				<fieldset
					aria-label="Category"
					className="flex min-w-0 flex-wrap gap-1.5"
				>
					<FilterChip
						onClick={() => onCategory("all")}
						pressed={category === "all"}
					>
						All
					</FilterChip>
					{categories.map((c) => (
						<FilterChip
							key={c}
							onClick={() => onCategory(category === c ? "all" : c)}
							pressed={category === c}
						>
							{CATEGORY_LABEL[c]}
						</FilterChip>
					))}
				</fieldset>
			) : null}
			{qualities.length > 1 ? (
				<OptionSelect
					aria-label="Output quality"
					className={stack ? "w-full" : "h-8 w-auto"}
					onValueChange={onQuality}
					options={[
						{
							label: "Any output quality",
							mark: { color: null },
							value: "all",
						},
						...qualities.map((q) => ({
							label: `Makes ${q}`,
							mark: { color: qualityColor(q) },
							value: q,
						})),
					]}
					value={quality}
				/>
			) : null}
			{signedIn ? (
				<label
					className={cn(
						"flex items-center gap-2 text-sm",
						!stack && "sm:ml-auto"
					)}
					htmlFor={readyId}
				>
					<Switch
						checked={onlyReady}
						id={readyId}
						onCheckedChange={onOnlyReady}
					/>
					I can craft this now
				</label>
			) : null}
		</div>
	);
}

/** The filters in a row; on a phone behind the Filters button. */
function FilterBar({
	filters,
	onClear,
	shown,
}: {
	filters: FilterProps;
	onClear: () => void;
	/** How many recipes the filters leave. */
	shown: number;
}) {
	const { category, onlyReady, quality } = filters;
	const active = [category !== "all", quality !== "all", onlyReady];
	return (
		<>
			<div className="hidden md:block">
				<BlueprintFilters {...filters} />
			</div>
			<div className="md:hidden">
				<PhoneFilters
					active={active.filter(Boolean).length}
					onClear={onClear}
					showLabel={shown === 1 ? "Show 1 recipe" : `Show ${shown} recipes`}
				>
					<BlueprintFilters {...filters} stack />
				</PhoneFilters>
			</div>
		</>
	);
}

/** No recipe passes the filters. `noneReady`: the player can craft none. */
function NothingShown({
	noneReady,
	onReset,
	source,
}: {
	noneReady: boolean;
	onReset: () => void;
	/** Where the items come from. */
	source: string;
}) {
	return (
		<Empty className="bg-card">
			<EmptyHeader>
				<EmptyTitle>
					{noneReady ? "You cannot craft anything yet" : "No recipe matches"}
				</EmptyTitle>
				<EmptyDescription>
					{noneReady
						? `Every recipe says what you are missing. ${source}`
						: "Try another category or output quality."}
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button onClick={onReset} variant="secondary">
					Show all recipes
				</Button>
			</EmptyContent>
		</Empty>
	);
}

/**
 * The Blueprints page: every recipe as a card (inputs, arrow, output, and
 * how many times the player could craft it now), the ones they have a
 * blueprint for first, filters, the last crafts and the rules. `state` is null
 * when signed out: the recipes are public, the counts are not there. On a phone the filters open from a Filters
 * button in the shared sheet from the bottom.
 */
export function BlueprintsView({
	blueprints,
	state,
	onOpen,
}: {
	blueprints: Blueprint[];
	state: CraftingState | null;
	onOpen: (blueprint: Blueprint) => void;
}) {
	// Kept in the browser: a recipe is a page of its own, and Back from it
	// came to a list without the filters.
	const { pending, reset, set, values } = useListMemory(BLUEPRINT_LIST);

	const statuses = useMemo(() => {
		const map = new Map<string, BlueprintStatus>();
		for (const blueprint of state ? blueprints : []) {
			const limit = limitLeft(blueprint, state?.craftedToday ?? {});
			const inventory = state?.inventory ?? [];
			map.set(blueprint.id, {
				limit,
				needs: needsOf(blueprint, inventory),
				owned: ownedBlueprints(blueprint, inventory),
				times: craftableTimes(blueprint, inventory, limit ?? undefined),
			});
		}
		return map;
	}, [blueprints, state]);
	const readyCount = [...statuses.values()].filter((s) => s.times > 0).length;
	const categories = BLUEPRINT_CATEGORIES.filter((c) =>
		blueprints.some((b) => b.category === c)
	);
	const qualities = ITEM_QUALITIES.filter((q) =>
		blueprints.some((b) => outputQuality(b.output) === q)
	);
	const { category, onlyReady, quality } = usableFilters(values, {
		categories,
		qualities,
		signedIn: state !== null,
	});
	const shown = ownedFirst(blueprints, state?.inventory ?? []).filter(
		(b) =>
			(category === "all" || b.category === category) &&
			(quality === "all" || outputQuality(b.output) === quality) &&
			!(onlyReady && (statuses.get(b.id)?.times ?? 0) === 0)
	);
	const filtered = onlyReady || category !== "all" || quality !== "all";
	const filterProps: FilterProps = {
		categories,
		category,
		onCategory: (next) => set({ category: next }),
		onOnlyReady: (next) => set({ onlyReady: next }),
		onQuality: (next) => set({ quality: next }),
		onlyReady,
		qualities,
		quality,
		signedIn: state !== null,
	};

	// Where the items come from, for a player who has too few.
	const weapons = blueprints.some(takesWeapons);
	const source = weapons
		? "Items drop while you play, and custom weapons from robots in Mann vs. Machine. Both are in chests too."
		: "Items drop in game, from chests and from the shop.";

	return (
		<PageContainer className="space-y-4">
			<SectionTabs />
			<header className="bp bp-sheet flex flex-wrap items-end justify-between gap-x-10 gap-y-5 px-5 py-6 sm:px-7">
				<div className="relative min-w-0 space-y-1.5">
					<h1 className="font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
						Blueprints
					</h1>
					<p className="max-w-prose text-[15px] text-muted-foreground">
						Craft parts into an item, or trade 10 items up for one of a better
						rarity. What you put in is destroyed, so you see the full list
						before you confirm.
					</p>
				</div>
				<div className="relative flex gap-8">
					<Stat label="Recipes" value={blueprints.length} />
					{state ? <Stat label="You can craft now" value={readyCount} /> : null}
				</div>
			</header>

			{state ? null : (
				<div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card p-4">
					<p className="text-sm">
						<span className="font-medium">
							Sign in to see what you can craft.
						</span>{" "}
						<span className="text-muted-foreground">
							Each recipe then shows how many times your items allow it, or what
							you are missing.
						</span>
					</p>
					<SteamSignInButton size="default" />
				</div>
			)}

			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
				<div className="space-y-4" {...pending}>
					{blueprints.length > 1 ? (
						<FilterBar
							filters={filterProps}
							onClear={reset}
							shown={shown.length}
						/>
					) : null}

					{state && readyCount === 0 && !onlyReady ? (
						<p className="rounded-2xl bg-card p-4 text-sm">
							<span className="font-medium">
								You cannot craft anything yet.
							</span>{" "}
							<span className="text-muted-foreground">
								Each recipe says what you are missing. {source}
							</span>
						</p>
					) : null}
					{shown.length === 0 ? (
						<NothingShown
							noneReady={onlyReady && readyCount === 0}
							onReset={reset}
							source={source}
						/>
					) : (
						<ul className="grid gap-3 sm:grid-cols-2">
							{shown.map((blueprint) => (
								<li key={blueprint.id}>
									<BlueprintCard
										blueprint={blueprint}
										onOpen={() => onOpen(blueprint)}
										status={statuses.get(blueprint.id) ?? null}
									/>
								</li>
							))}
						</ul>
					)}
					{filtered && shown.length > 0 ? (
						<p className="text-muted-foreground text-xs">
							Showing {shown.length} of {blueprints.length} recipes.{" "}
							<button
								className="underline underline-offset-2 hover:text-foreground"
								onClick={reset}
								type="button"
							>
								Show all
							</button>
						</p>
					) : null}
				</div>
				<aside className="space-y-4">
					{state ? <CraftHistory history={state.history} /> : null}
					<CraftingRules
						daily={blueprints.some((b) => b.dailyLimit !== null)}
						paid={blueprints.some((b) => b.output.kind === "pool")}
						usesUp={blueprints.some((b) => blueprintItemOf(b))}
						weapons={weapons}
					/>
				</aside>
			</div>
		</PageContainer>
	);
}
