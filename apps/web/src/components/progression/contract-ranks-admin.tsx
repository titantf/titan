"use client";

// Admin: the class contract rank ladder (S Class to 100 Year Contract). Each
// rank's player level, the finished contracts of the rank below it needs,
// and the default time limit of its contracts. Saved with a reason (audited).
import {
	CLASS_TIERS,
	type ClassTier,
	priorContract,
	RANK_DEFAULTS,
	RANK_LIMITS,
	RANK_NAMES,
	type RankRule,
	type RankRules,
	rankPrior,
} from "@hype/contracts/contract-ranks";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import {
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { StackCell, StackTable } from "@/components/admin/kit/stack-table";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryView } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { Section } from "./section";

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

	return (
		<Section
			description="Class contracts climb one ladder. A player takes a rank once they reach its level and have finished enough contracts of the rank below (S Class counts bounties). A contract without its own time limit gets its rank's."
			title="Contract ranks"
		>
			{/* The whole table keeps its place while it loads, so the cards below stay put. */}
			<QueryView
				data={draft ?? ranks.data?.rules}
				error={ranks.error}
				errorClassName=""
				errorTitle="Could not load the ranks"
				label="Loading the contract ranks"
				onRetry={() => ranks.refetch()}
				sample={RANK_DEFAULTS}
			>
				{(rules) => (
					<RanksForm
						onChange={setDraft}
						onSave={(reason) => save.mutateAsync({ reason, rules })}
						rules={rules}
						saved={ranks.data?.rules ?? rules}
						saving={save.isPending}
					/>
				)}
			</QueryView>
		</Section>
	);
}

function RanksForm({
	onChange,
	onSave,
	rules,
	saved,
	saving,
}: {
	onChange: (rules: RankRules) => void;
	onSave: (reason: string) => Promise<unknown>;
	/** What the fields show: the saved rules with the changes made here. */
	rules: RankRules;
	saved: RankRules;
	saving: boolean;
}) {
	const set = (tier: ClassTier, key: keyof RankRule, value: number) =>
		onChange({ ...rules, [tier]: { ...rules[tier], [key]: value } });
	const valid = CLASS_TIERS.every((tier) =>
		FIELDS.every(({ key }) => inRange(key, rules[tier][key]))
	);
	const dirty = JSON.stringify(rules) !== JSON.stringify(saved);

	return (
		<>
			<StackTable stack="xl">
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
							<StackCell lead>
								<div className="font-medium">{RANK_NAMES[tier].name}</div>
								<div className="text-muted-foreground text-xs">
									after {priorContract(rankPrior(tier))}s
								</div>
							</StackCell>
							{FIELDS.map(({ key, label, unit }) => (
								<StackCell className="w-36" key={key} label={label}>
									<Input
										aria-invalid={!inRange(key, rules[tier][key])}
										aria-label={`${RANK_NAMES[tier].name} ${label.toLowerCase()} (${unit})`}
										inputMode="numeric"
										max={RANK_LIMITS[key].max}
										min={RANK_LIMITS[key].min}
										onChange={(e) => set(tier, key, Number(e.target.value))}
										type="number"
										value={rules[tier][key]}
									/>
								</StackCell>
							))}
						</TableRow>
					))}
				</TableBody>
			</StackTable>
			<div className="flex justify-end gap-2 px-3 py-2.5">
				<Button
					busy={saving}
					disabled={!dirty}
					onClick={() => onChange(saved)}
					size="sm"
					variant="ghost"
				>
					Undo changes
				</Button>
				<ReasonDialog
					confirmLabel="Save ranks"
					description="Level and finished-contract rules apply from the next accept. A new time limit also moves the deadline of running contracts that use their rank's limit."
					onConfirm={onSave}
					title="Save the contract ranks?"
					trigger={
						<Button busy={saving} disabled={!(dirty && valid)} size="sm" />
					}
				>
					Save ranks
				</ReasonDialog>
			</div>
		</>
	);
}
