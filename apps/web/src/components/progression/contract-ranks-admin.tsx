"use client";

// Admin: the class contract rank ladder (S Class to 100 Year Quest). Each
// rank's player level, the finished contracts of the rank below it needs,
// and the default time limit of its contracts. Saved with a reason (audited).
import type {
	ClassTier,
	RankRule,
	RankRules,
} from "@hype/contracts/contract-ranks";
import {
	CLASS_TIERS,
	priorName,
	RANK_LIMITS,
	RANK_NAMES,
	rankPrior,
} from "@hype/contracts/contract-ranks";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { Section, SectionEmpty } from "./section";

const PATH = "/api/progression/admin/contract-ranks";
const KEY = ["progression-admin", "contract-ranks"] as const;

const FIELDS: { key: keyof RankRule; label: string; unit: string }[] = [
	{ key: "minLevel", label: "Player level", unit: "level" },
	{ key: "clears", label: "Finished first", unit: "contracts" },
	{ key: "timeLimitDays", label: "Time limit", unit: "days" },
];

const inRange = (key: keyof RankRule, value: number) =>
	Number.isInteger(value) &&
	value >= RANK_LIMITS[key].min &&
	value <= RANK_LIMITS[key].max;

export function ContractRanksAdmin() {
	const queryClient = useQueryClient();
	const ranks = useQuery({
		queryFn: () => api.get<{ rules: RankRules }>(PATH),
		queryKey: KEY,
	});
	const [draft, setDraft] = useState<RankRules | null>(null);
	useEffect(() => {
		if (ranks.data) {
			setDraft(ranks.data.rules);
		}
	}, [ranks.data]);
	const save = useMutation({
		mutationFn: (v: { reason: string; rules: RankRules }) =>
			api.put<{ rules: RankRules }>(PATH, v),
		onError: (error) =>
			toast.error(error instanceof ApiError ? error.message : "Request failed"),
		onSuccess: (data) => {
			toast.success("Contract ranks saved");
			queryClient.setQueryData(KEY, data);
		},
	});

	if (!draft) {
		return (
			<Section title="Contract ranks">
				<SectionEmpty>
					{ranks.isError ? "Could not load the ranks." : "Loading ranks…"}
				</SectionEmpty>
			</Section>
		);
	}
	const set = (tier: ClassTier, key: keyof RankRule, value: number) =>
		setDraft({ ...draft, [tier]: { ...draft[tier], [key]: value } });
	const valid = CLASS_TIERS.every((tier) =>
		FIELDS.every(({ key }) => inRange(key, draft[tier][key]))
	);
	const dirty = JSON.stringify(draft) !== JSON.stringify(ranks.data?.rules);

	return (
		<Section
			description="Class contracts climb one ladder. A player takes a rank once they reach its level and have finished enough contracts of the rank below (S Class counts job contracts). A contract without its own time limit gets its rank's."
			title="Contract ranks"
		>
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Rank</TableHead>
						{FIELDS.map((f) => (
							<TableHead className="w-36" key={f.key}>
								{f.label}
							</TableHead>
						))}
					</TableRow>
				</TableHeader>
				<TableBody>
					{CLASS_TIERS.map((tier) => (
						<TableRow key={tier}>
							<TableCell>
								<div className="font-medium">{RANK_NAMES[tier].name}</div>
								<div className="text-muted-foreground text-xs">
									after {priorName(rankPrior(tier))} contracts
								</div>
							</TableCell>
							{FIELDS.map(({ key, label, unit }) => (
								<TableCell key={key}>
									<Input
										aria-invalid={!inRange(key, draft[tier][key])}
										aria-label={`${RANK_NAMES[tier].name} ${label.toLowerCase()} (${unit})`}
										inputMode="numeric"
										max={RANK_LIMITS[key].max}
										min={RANK_LIMITS[key].min}
										onChange={(e) => set(tier, key, Number(e.target.value))}
										type="number"
										value={draft[tier][key]}
									/>
								</TableCell>
							))}
						</TableRow>
					))}
				</TableBody>
			</Table>
			<div className="flex justify-end gap-2 px-3 py-2.5">
				<Button
					disabled={!dirty || save.isPending}
					onClick={() => setDraft(ranks.data?.rules ?? draft)}
					size="sm"
					variant="ghost"
				>
					Undo changes
				</Button>
				<ReasonDialog
					confirmLabel="Save ranks"
					description="Level and finished-contract rules apply from the next accept. A new time limit also moves the deadline of running contracts that use their rank's limit."
					onConfirm={(reason) => save.mutate({ reason, rules: draft })}
					title="Save the contract ranks?"
					trigger={
						<Button disabled={!(dirty && valid) || save.isPending} size="sm" />
					}
				>
					Save ranks
				</ReasonDialog>
			</div>
		</Section>
	);
}
