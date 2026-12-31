"use client";

// Sort and filters of the Player bounties board, kept in the URL (the page is a
// server component that reads them back).
import {
	PLAYER_CONTRACT_CLASSES,
	PLAYER_CONTRACT_LAW,
	PLAYER_CONTRACT_LAW_CODES,
	PLAYER_CONTRACT_SORTS,
	type PlayerContractSort,
} from "@hype/contracts/player-contract-rules";
import { OptionSelect } from "@hype/ui/components/option-select";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { FiltersButton } from "@/components/site/filters-button";
import { RememberedReset } from "@/components/site/remembered-list";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

const SORT_LABEL: Record<PlayerContractSort, string> = {
	ending: "Ending soon",
	newest: "Newest",
	reward: "Reward",
	slots: "Slots left",
};

const MIN_REWARDS = [0, 500, 2000, 10_000, 50_000];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The URL params of the three filters (the sort is not one). */
const FILTER_KEYS = ["code", "class", "minRewardCents"] as const;

/** A select of the board; in the sheet it gets a visible label and the full width. */
function Field({
	label,
	stack,
	children,
}: {
	label: string;
	stack: boolean;
	children: ReactNode;
}): ReactNode {
	if (!stack) {
		return children;
	}
	return (
		<div className="space-y-1.5">
			<p className="font-medium text-sm">{label}</p>
			{children}
		</div>
	);
}

/** Objective, class and smallest reward. */
function FilterSelects({
	query,
	go,
	stack = false,
}: {
	query: Partial<Record<string, string>>;
	go: (key: string, value: string) => void;
	/** One under the other at full width (the phone's sheet). */
	stack?: boolean;
}) {
	return (
		<>
			<Field label="Objective" stack={stack}>
				<OptionSelect
					aria-label="Objective"
					className={stack ? "w-full" : "w-44"}
					onValueChange={(next) => go("code", next)}
					options={[
						{ label: "Any objective", value: "" },
						...PLAYER_CONTRACT_LAW_CODES.map((c) => ({
							label: PLAYER_CONTRACT_LAW[c].label,
							value: c,
						})),
					]}
					value={query.code ?? ""}
				/>
			</Field>
			<Field label="Class" stack={stack}>
				<OptionSelect
					aria-label="Class"
					className={stack ? "w-full" : "w-36"}
					onValueChange={(next) => go("class", next)}
					options={[
						{ label: "Any class", value: "" },
						...PLAYER_CONTRACT_CLASSES.map((c) => ({
							label: cap(c),
							value: c,
						})),
					]}
					value={query.class ?? ""}
				/>
			</Field>
			<Field label="Smallest reward" stack={stack}>
				<OptionSelect
					aria-label="Smallest reward"
					className={stack ? "w-full" : "w-36"}
					onValueChange={(next) => go("minRewardCents", next)}
					options={MIN_REWARDS.map((c) => ({
						label: c === 0 ? "Any reward" : `$${c / 100} or more`,
						value: c === 0 ? "" : String(c),
					}))}
					value={query.minRewardCents ?? ""}
				/>
			</Field>
		</>
	);
}

/**
 * The sort and the filters above the board. On a phone the three filters
 * open from a Filters button in the shared sheet from the bottom.
 */
export function BoardControls({
	query,
}: {
	query: Partial<Record<string, string>>;
}) {
	const router = useRouter();
	const [sheetOpen, setSheetOpen] = useState(false);
	const sheetMounted = useOpenedOnce(sheetOpen);
	const push = (patch: Record<string, string>) => {
		const qs = new URLSearchParams(
			Object.entries(query).filter(
				(e): e is [string, string] => typeof e[1] === "string"
			)
		);
		for (const [key, value] of Object.entries(patch)) {
			if (value) {
				qs.set(key, value);
			} else {
				qs.delete(key);
			}
		}
		qs.delete("page");
		router.push(`/workshop/contracts?${qs.toString()}` as Route);
	};
	const go = (key: string, value: string) => push({ [key]: value });
	const active = FILTER_KEYS.filter((key) => query[key]).length;
	return (
		<div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 p-2">
			{/* Below xl the filters have a line of their own, from the left edge. */}
			<div className="md:max-xl:w-full">
				<ToggleGroup
					aria-label="Sort"
					className="flex-wrap"
					onValueChange={(v) => {
						const [next] = v as string[];
						if (next) {
							go("sort", next === "newest" ? "" : next);
						}
					}}
					size="sm"
					value={[query.sort ?? "newest"]}
					variant="outline"
				>
					{PLAYER_CONTRACT_SORTS.map((s) => (
						<ToggleGroupItem key={s} value={s}>
							{SORT_LABEL[s]}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			</div>
			<FiltersButton
				active={active}
				className="flex-1 md:hidden"
				onClick={() => setSheetOpen(true)}
			/>
			<div className="hidden flex-wrap gap-2 md:flex xl:ml-auto">
				<FilterSelects go={go} query={query} />
			</div>
			<RememberedReset />
			{sheetMounted ? (
				<FilterSheet
					canClear={active > 0}
					onClear={() =>
						push(Object.fromEntries(FILTER_KEYS.map((key) => [key, ""])))
					}
					onOpenChange={setSheetOpen}
					open={sheetOpen}
					showLabel="Show contracts"
				>
					<div className="space-y-4 pb-2">
						<FilterSelects go={go} query={query} stack />
					</div>
				</FilterSheet>
			) : null}
		</div>
	);
}
