"use client";

// Sort and filters of the Player Jobs board, kept in the URL (the page is a
// server component that reads them back).
import type { PlayerContractSort } from "@hype/contracts/player-contract-rules";
import {
	PLAYER_CONTRACT_CLASSES,
	PLAYER_CONTRACT_LAW,
	PLAYER_CONTRACT_LAW_CODES,
	PLAYER_CONTRACT_SORTS,
} from "@hype/contracts/player-contract-rules";
import { NativeSelect } from "@hype/ui/components/native-select";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import type { Route } from "next";
import { useRouter } from "next/navigation";

const SORT_LABEL: Record<PlayerContractSort, string> = {
	ending: "Ending soon",
	newest: "Newest",
	reward: "Reward",
	slots: "Slots left",
};

const MIN_REWARDS = [0, 500, 2000, 10_000, 50_000];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function BoardControls({
	query,
}: {
	query: Partial<Record<string, string>>;
}) {
	const router = useRouter();
	const go = (key: string, value: string) => {
		const qs = new URLSearchParams(
			Object.entries(query).filter(
				(e): e is [string, string] => typeof e[1] === "string"
			)
		);
		if (value) {
			qs.set(key, value);
		} else {
			qs.delete(key);
		}
		qs.delete("page");
		router.push(`/workshop/contracts?${qs.toString()}` as Route);
	};
	return (
		<div className="bg-muted/50 flex flex-wrap items-center gap-2 rounded-xl p-2">
			<ToggleGroup
				aria-label="Sort"
				onValueChange={(v) => {
					const [next] = v as string[];
					if (next) {
						go("sort", next === "newest" ? "" : next);
					}
				}}
				size="sm"
				value={[query.sort ?? "newest"]}
			>
				{PLAYER_CONTRACT_SORTS.map((s) => (
					<ToggleGroupItem key={s} value={s}>
						{SORT_LABEL[s]}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			<div className="ml-auto flex flex-wrap gap-2">
				<NativeSelect
					aria-label="Objective"
					className="w-44"
					onChange={(e) => go("code", e.target.value)}
					value={query.code ?? ""}
				>
					<option value="">Any objective</option>
					{PLAYER_CONTRACT_LAW_CODES.map((c) => (
						<option key={c} value={c}>
							{PLAYER_CONTRACT_LAW[c].label}
						</option>
					))}
				</NativeSelect>
				<NativeSelect
					aria-label="Class"
					className="w-36"
					onChange={(e) => go("class", e.target.value)}
					value={query.class ?? ""}
				>
					<option value="">Any class</option>
					{PLAYER_CONTRACT_CLASSES.map((c) => (
						<option key={c} value={c}>
							{cap(c)}
						</option>
					))}
				</NativeSelect>
				<NativeSelect
					aria-label="Smallest reward"
					className="w-36"
					onChange={(e) => go("minRewardCents", e.target.value)}
					value={query.minRewardCents ?? ""}
				>
					{MIN_REWARDS.map((c) => (
						<option key={c} value={c === 0 ? "" : String(c)}>
							{c === 0 ? "Any reward" : `$${c / 100} or more`}
						</option>
					))}
				</NativeSelect>
			</div>
		</div>
	);
}
