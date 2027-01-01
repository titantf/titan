"use client";

import {
	BAN_REVIEW_LIMITS,
	type BanReviewSettings,
	type BanReviewSettingsInput,
	type BanReviewSettingsResponse,
} from "@hype/contracts/ban-reviews";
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
import { useSavedForm } from "@/hooks/use-saved-form";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { formatDateTime } from "@/lib/format";
import { toast } from "@/lib/toast";

import { BAN_REVIEWS_KEY } from "./review-bits";

const PATH = "/api/admin/ban-reviews/settings";
const KEY = [...BAN_REVIEWS_KEY, "settings"] as const;

const FIELDS: {
	hint: string;
	key: keyof BanReviewSettings;
	label: string;
	max: number;
}[] = [
	{
		hint: "Share of the staff who may vote that one side needs, rounded up.",
		key: "percent",
		label: "Votes needed (%)",
		max: 100,
	},
	{
		hint: "Fewest votes a side needs, whatever the share (never more than the voters).",
		key: "minimum",
		label: "Minimum votes",
		max: BAN_REVIEW_LIMITS.maxMinimum,
	},
	{
		hint: "Website bans this long or longer, and permanent bans, go to a vote.",
		key: "reviewMinDays",
		label: "Vote on bans from (days)",
		max: BAN_REVIEW_LIMITS.maxReviewMinDays,
	},
];

type Draft = Record<keyof BanReviewSettings, string>;

const toDraft = (s: BanReviewSettings): Draft => ({
	minimum: String(s.minimum),
	percent: String(s.percent),
	reviewMinDays: String(s.reviewMinDays),
});

function SettingsEditor({ data }: { data: BanReviewSettingsResponse }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	// The page shows its last copy first: the fields follow the newer rules.
	const { draft, saved, setDraft } = useSavedForm(data, toDraft);
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: (body: BanReviewSettingsInput) =>
			api.put<BanReviewSettingsResponse>(PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res, sent) => {
			attempt.reset();
			setReason("");
			saved(toDraft(sent), res);
			queryClient.setQueryData(KEY, res);
			toast.success(
				`Saved. New cases need ${res.percent}% of the voters, at least ${res.minimum}.`
			);
		},
	});
	const parsed = Object.fromEntries(
		FIELDS.map((f) => [f.key, Number.parseInt(draft[f.key], 10)])
	) as BanReviewSettings;
	const valid =
		FIELDS.every(
			(f) => Number.isInteger(parsed[f.key]) && parsed[f.key] >= 1
		) && reason.trim().length >= 3;
	const submit = (e: FormEvent) => {
		e.preventDefault();
		save.mutate({ ...parsed, reason: reason.trim() });
	};
	return (
		<Panel>
			<PanelTitle
				hint={
					data.updatedAt
						? `Last changed ${formatDateTime(data.updatedAt)}. Open cases keep the rules they started with.`
						: "Using the defaults. Open cases keep the rules they started with."
				}
				title="Vote rules (root)"
			/>
			<form className="mt-4 grid gap-4" onSubmit={submit}>
				<div className="grid gap-4 sm:grid-cols-3">
					{FIELDS.map((f) => (
						<Field key={f.key}>
							<FieldLabel htmlFor={`ban-reviews-${f.key}`}>
								{f.label}
							</FieldLabel>
							<Input
								id={`ban-reviews-${f.key}`}
								inputMode="numeric"
								max={f.max}
								min={1}
								onChange={(e) =>
									setDraft((d) => ({ ...d, [f.key]: e.target.value }))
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
					<FieldLabel htmlFor="ban-reviews-settings-reason">Reason</FieldLabel>
					<Textarea
						id="ban-reviews-settings-reason"
						maxLength={500}
						minLength={3}
						onChange={(e) => setReason(e.target.value)}
						required
						value={reason}
					/>
					<FieldDescription>
						Stored in the staff audit log, which every admin can read.
					</FieldDescription>
				</Field>
				<div className="flex justify-end">
					<Button busy={save.isPending} disabled={!valid} type="submit">
						{save.isPending ? "Saving…" : "Save rules"}
					</Button>
				</div>
			</form>
		</Panel>
	);
}

/** The rules in one line, for staff who may not change them. */
function RulesNote({ data }: { data: BanReviewSettingsResponse }) {
	return (
		<Panel>
			<PanelTitle
				hint={`Bans of ${data.reviewMinDays} days or longer, appeals and unbans of another staff member's ban go to a vote. A side needs ${data.percent}% of the voters, at least ${data.minimum}. The issuer, the player and whoever asked cannot vote. Root sets these rules.`}
				title="How a case is decided"
			/>
		</Panel>
	);
}

/**
 * The share of staff a ban decision needs: a form for root, the same rules
 * in words for everyone else.
 */
export function BanReviewSettingsForm({ canEdit }: { canEdit: boolean }) {
	const query = useQuery({
		queryFn: () => api.get<BanReviewSettingsResponse>(PATH),
		queryKey: KEY,
	});
	return (
		<QueryState
			empty={null}
			error={firstLoadError(query)}
			isEmpty={false}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<SkeletonList className="h-16" count={2} />}
		>
			{query.data && canEdit ? <SettingsEditor data={query.data} /> : null}
			{query.data && !canEdit ? <RulesNote data={query.data} /> : null}
		</QueryState>
	);
}
