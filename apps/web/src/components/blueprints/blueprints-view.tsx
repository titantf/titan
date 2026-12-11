"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { NativeSelect } from "@hype/ui/components/native-select";
import { Switch } from "@hype/ui/components/switch";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { useId, useMemo, useState } from "react";

import { PageContainer } from "@/components/site/page-header";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { ITEM_QUALITIES } from "@/lib/items";
import type { BlueprintStatus } from "./blueprint-card";
import { BlueprintCard } from "./blueprint-card";
import { CraftHistory } from "./craft-history";
import { CraftingRules } from "./crafting-rules";
import { craftableTimes, needsOf } from "./fill";
import { CATEGORIES, CATEGORY_LABEL, outputQuality } from "./labels";
import { limitLeft } from "./rules";
import type { Blueprint, BlueprintCategory, CraftingState } from "./types";

const ON =
	"bg-tint aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand";

/** The big number of the header: sheets, and how many are ready. */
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

/**
 * The Blueprints page: every blueprint as a card (inputs, arrow, output, and
 * how many times the player could craft it now), filters, the last crafts
 * and the rules. `state` is null when signed out: the blueprints are public,
 * the counts are not there.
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
	const [onlyReady, setOnlyReady] = useState(false);
	const [category, setCategory] = useState<BlueprintCategory | "all">("all");
	const [quality, setQuality] = useState("all");
	const readyId = useId();

	const statuses = useMemo(() => {
		const map = new Map<string, BlueprintStatus>();
		for (const blueprint of state ? blueprints : []) {
			const limit = limitLeft(blueprint, state?.craftedToday ?? {});
			const inventory = state?.inventory ?? [];
			map.set(blueprint.id, {
				limit,
				needs: needsOf(blueprint, inventory),
				times: craftableTimes(blueprint, inventory, limit ?? undefined),
			});
		}
		return map;
	}, [blueprints, state]);
	const readyCount = [...statuses.values()].filter((s) => s.times > 0).length;
	const qualities = ITEM_QUALITIES.filter((q) =>
		blueprints.some((b) => outputQuality(b.output) === q)
	);
	const shown = blueprints.filter(
		(b) =>
			(category === "all" || b.category === category) &&
			(quality === "all" || outputQuality(b.output) === quality) &&
			!(onlyReady && (statuses.get(b.id)?.times ?? 0) === 0)
	);
	const filtered = onlyReady || category !== "all" || quality !== "all";
	const reset = () => {
		setOnlyReady(false);
		setCategory("all");
		setQuality("all");
	};

	return (
		<PageContainer className="space-y-4">
			<header className="bp bp-sheet flex flex-wrap items-end justify-between gap-x-10 gap-y-5 px-5 py-6 sm:px-7">
				<div className="relative min-w-0 space-y-1.5">
					<h1 className="font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
						Blueprints
					</h1>
					<p className="max-w-prose text-[15px] text-muted-foreground">
						Put items in, get an item out. What you put in is destroyed, so
						every blueprint shows the full list before you confirm.
					</p>
				</div>
				<div className="relative flex gap-8">
					<Stat label="Blueprints" value={blueprints.length} />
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
							Each blueprint then shows how many times your items allow it, or
							what you are missing.
						</span>
					</p>
					<SteamSignInButton size="default" />
				</div>
			)}

			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
				<div className="space-y-4">
					<div className="flex flex-wrap items-center gap-x-4 gap-y-3">
						<ToggleGroup
							aria-label="Category"
							className="flex-wrap"
							onValueChange={(value) =>
								setCategory(
									(value[0] as BlueprintCategory | undefined) ?? "all"
								)
							}
							size="sm"
							value={[category]}
						>
							<ToggleGroupItem className={ON} value="all">
								All
							</ToggleGroupItem>
							{CATEGORIES.map((c) => (
								<ToggleGroupItem className={ON} key={c} value={c}>
									{CATEGORY_LABEL[c]}
								</ToggleGroupItem>
							))}
						</ToggleGroup>
						<NativeSelect
							aria-label="Output quality"
							className="h-7 w-auto text-[0.8rem]"
							onChange={(event) => setQuality(event.target.value)}
							value={quality}
						>
							<option value="all">Any output quality</option>
							{qualities.map((q) => (
								<option key={q} value={q}>
									Makes {q}
								</option>
							))}
						</NativeSelect>
						{state ? (
							<label
								className="flex items-center gap-2 text-sm sm:ml-auto"
								htmlFor={readyId}
							>
								<Switch
									checked={onlyReady}
									id={readyId}
									onCheckedChange={setOnlyReady}
								/>
								I can craft this now
							</label>
						) : null}
					</div>

					{state && readyCount === 0 && !onlyReady ? (
						<p className="rounded-2xl bg-card p-4 text-sm">
							<span className="font-medium">
								You cannot craft anything yet.
							</span>{" "}
							<span className="text-muted-foreground">
								Each blueprint says what you are missing. Items drop in game,
								from chests and from the shop.
							</span>
						</p>
					) : null}
					{shown.length === 0 ? (
						<Empty className="bg-card">
							<EmptyHeader>
								<EmptyTitle>
									{onlyReady && readyCount === 0
										? "You cannot craft anything yet"
										: "No blueprint matches"}
								</EmptyTitle>
								<EmptyDescription>
									{onlyReady && readyCount === 0
										? "Every blueprint says what you are missing. Items drop in game, from chests and from the shop."
										: "Try another category or output quality."}
								</EmptyDescription>
							</EmptyHeader>
							<EmptyContent>
								<Button onClick={reset} variant="secondary">
									Show all blueprints
								</Button>
							</EmptyContent>
						</Empty>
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
							Showing {shown.length} of {blueprints.length} blueprints.{" "}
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
					<CraftingRules />
				</aside>
			</div>
		</PageContainer>
	);
}
