"use client";

import type {
	RewardTicketSettings,
	RewardTicketSettingsResponse,
} from "@hype/contracts/reward-tickets";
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
import { countLabel, formatDateTime } from "@/lib/format";
import { toast } from "@/lib/toast";

const PATH = "/api/admin/tickets/settings";
const KEY = ["admin", "tickets", "settings"] as const;

const FIELDS: {
	hint: string;
	key: keyof RewardTicketSettings;
	label: string;
}[] = [
	{
		hint: "Tickets per approved player, cheater, bug or content report.",
		key: "perReport",
		label: "Per approved report",
	},
	{
		hint: "Tickets per accepted workshop item.",
		key: "perWorkshop",
		label: "Per accepted workshop item",
	},
	{
		hint: "Tickets one Titan+ redemption costs.",
		key: "redeemCost",
		label: "Titan+ price (tickets)",
	},
	{
		hint: "Days of Titan+ one redemption gives.",
		key: "redeemDays",
		label: "Titan+ days per redemption",
	},
];

type Draft = Record<keyof RewardTicketSettings, string>;

const toDraft = (s: RewardTicketSettings): Draft => ({
	perReport: String(s.perReport),
	perWorkshop: String(s.perWorkshop),
	redeemCost: String(s.redeemCost),
	redeemDays: String(s.redeemDays),
});

function SettingsEditor({ data }: { data: RewardTicketSettingsResponse }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	// Only what was typed: the rest follows what is saved.
	const [typed, setTyped] = useState<Partial<Draft>>({});
	const draft: Draft = { ...toDraft(data), ...typed };
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: (body: Partial<RewardTicketSettings> & { reason: string }) =>
			api.put<RewardTicketSettingsResponse>(PATH, body, {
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
			queryClient.invalidateQueries({ queryKey: ["tickets"] });
			toast.success(
				`Saved. ${countLabel(res.redeemCost, "ticket")} now buy ${countLabel(res.redeemDays, "day")} of Titan+.`
			);
		},
	});
	const parsed = Object.fromEntries(
		FIELDS.map((f) => [f.key, Number.parseInt(draft[f.key], 10)])
	) as RewardTicketSettings;
	const changed = changedFields(parsed, data);
	const valid =
		FIELDS.every((f) => Number.isInteger(parsed[f.key])) &&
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
				title="Earn and redeem"
			/>
			<form className="mt-3 grid gap-4" onSubmit={submit}>
				<div className="grid gap-4 sm:grid-cols-2">
					{FIELDS.map((f) => (
						<Field key={f.key}>
							<FieldLabel htmlFor={`tickets-${f.key}`}>{f.label}</FieldLabel>
							<Input
								id={`tickets-${f.key}`}
								inputMode="numeric"
								min={f.key === "perReport" || f.key === "perWorkshop" ? 0 : 1}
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
					<FieldLabel htmlFor="tickets-settings-reason">Reason</FieldLabel>
					<Textarea
						id="tickets-settings-reason"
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

/** Staff form for the reward ticket earn rates and Titan+ price. */
export function TicketSettingsForm() {
	const query = useQuery({
		queryFn: () => api.get<RewardTicketSettingsResponse>(PATH),
		queryKey: KEY,
	});
	return (
		<QueryState
			empty={null}
			error={firstLoadError(query)}
			isEmpty={false}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<SkeletonList className="h-16" count={3} />}
		>
			{query.data ? <SettingsEditor data={query.data} /> : null}
		</QueryState>
	);
}
