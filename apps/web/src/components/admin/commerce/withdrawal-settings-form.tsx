"use client";

import type {
	WithdrawalSettings,
	WithdrawalSettingsResponse,
} from "@hype/contracts/withdrawal-requirements";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { toastError } from "@/components/commerce/use-api-error";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { changedFields } from "@/lib/changed-fields";
import { formatDateTime } from "@/lib/format";
import { toast } from "@/lib/toast";

const PATH = "/api/admin/withdrawals/settings";
const KEY = ["admin", "withdrawals", "settings"] as const;

const FIELDS: {
	hint: string;
	key: keyof WithdrawalSettings;
	label: string;
	max: number;
	/** Lowest number allowed; 0 when it is left out. */
	min?: number;
}[] = [
	{
		hint: "Lowest Titan level. 0 turns this off.",
		key: "minLevel",
		label: "Level",
		max: 500,
	},
	{
		hint: "Hours played on Titan servers. 0 turns this off.",
		key: "minPlayHours",
		label: "Hours played",
		max: 10_000,
	},
	{
		hint: "Days since the player joined Titan. 0 turns this off.",
		key: "minAccountDays",
		label: "Account age (days)",
		max: 3650,
	},
	{
		hint: "Lowest trade reputation. 0 means not below zero, -1000 lets everyone withdraw.",
		key: "minReputation",
		label: "Trade reputation",
		max: 1000,
		min: -1000,
	},
	{
		hint: "Refined per player in 24 hours at the lowest level. 0 stops withdrawals at that level.",
		key: "dailyRefined",
		label: "Daily limit (refined)",
		max: 1000,
	},
	{
		hint: "More refined per 24 hours for each level above the lowest one.",
		key: "dailyPerLevel",
		label: "Extra per level (refined)",
		max: 100,
	},
	{
		hint: "More refined per 24 hours for each point of trade reputation above 0, at most 10 in all.",
		key: "dailyPerReputation",
		label: "Extra per reputation point (refined)",
		max: 100,
	},
	{
		hint: "Nobody can withdraw more than this in 24 hours. 0 stops all withdrawals.",
		key: "dailyMax",
		label: "Highest daily limit (refined)",
		max: 1000,
	},
];

type Draft = Record<keyof WithdrawalSettings, string>;

const toDraft = (s: WithdrawalSettings): Draft => ({
	dailyMax: String(s.dailyMax),
	dailyPerLevel: String(s.dailyPerLevel),
	dailyPerReputation: String(s.dailyPerReputation),
	dailyRefined: String(s.dailyRefined),
	minAccountDays: String(s.minAccountDays),
	minLevel: String(s.minLevel),
	minPlayHours: String(s.minPlayHours),
	minReputation: String(s.minReputation),
});

function SettingsEditor({ data }: { data: WithdrawalSettingsResponse }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	// Only what was typed: the rest follows what is saved.
	const [typed, setTyped] = useState<Partial<Draft>>({});
	const draft: Draft = { ...toDraft(data), ...typed };
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: (body: Partial<WithdrawalSettings> & { reason: string }) =>
			api.put<WithdrawalSettingsResponse>(PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			setReason("");
			setTyped({});
			queryClient.setQueryData(KEY, res);
			queryClient.invalidateQueries({ queryKey: ["commerce"] });
			toast.success("Saved. New withdrawals follow these numbers now.");
		},
	});
	const parsed = Object.fromEntries(
		FIELDS.map((f) => [f.key, Number.parseInt(draft[f.key], 10)])
	) as WithdrawalSettings;
	const changed = changedFields(parsed, data);
	const valid =
		FIELDS.every(
			(f) => parsed[f.key] >= (f.min ?? 0) && parsed[f.key] <= f.max
		) &&
		Object.keys(changed).length > 0 &&
		reason.trim().length >= 3;
	const submit = (e: FormEvent) => {
		e.preventDefault();
		save.mutate({ ...changed, reason: reason.trim() });
	};
	return (
		<Panel>
			<PanelTitle
				hint={
					data.updatedAt
						? `Last changed ${formatDateTime(data.updatedAt)}`
						: "Using the defaults"
				}
				title="Requirements and daily limit"
			/>
			<form className="mt-3 grid gap-4" onSubmit={submit}>
				<div className="grid gap-4 sm:grid-cols-2">
					{FIELDS.map((f) => (
						<Field key={f.key}>
							<FieldLabel htmlFor={`withdrawals-${f.key}`}>
								{f.label}
							</FieldLabel>
							<Input
								id={`withdrawals-${f.key}`}
								inputMode={f.min ? "text" : "numeric"}
								max={f.max}
								min={f.min ?? 0}
								onChange={(e) =>
									setTyped((d) => ({ ...d, [f.key]: e.target.value }))
								}
								required
								step={1}
								type="number"
								value={draft[f.key]}
							/>
							<FieldDescription>{f.hint}</FieldDescription>
						</Field>
					))}
				</div>
				<Field>
					<FieldLabel htmlFor="withdrawals-settings-reason">Reason</FieldLabel>
					<Textarea
						id="withdrawals-settings-reason"
						maxLength={500}
						minLength={3}
						onChange={(e) => setReason(e.target.value)}
						required
						value={reason}
					/>
					<FieldDescription>Stored in the staff audit log.</FieldDescription>
				</Field>
				<div className="flex justify-end">
					<Button busy={save.isPending} disabled={!valid} type="submit">
						{save.isPending ? "Saving…" : "Save"}
					</Button>
				</div>
			</form>
		</Panel>
	);
}

/** Staff form for what a player needs to withdraw metal. */
export function WithdrawalSettingsForm() {
	const query = useQuery({
		queryFn: () => api.get<WithdrawalSettingsResponse>(PATH),
		queryKey: KEY,
	});
	return (
		<QueryState
			empty={null}
			error={firstLoadError(query)}
			isEmpty={false}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<SkeletonList className="h-16" count={4} />}
		>
			{query.data ? <SettingsEditor data={query.data} /> : null}
		</QueryState>
	);
}
