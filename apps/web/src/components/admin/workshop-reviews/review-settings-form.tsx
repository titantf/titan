"use client";

import { STAFF_VOTE_LIMITS } from "@hype/contracts/staff-votes";
import type {
	WorkshopReviewSettingsInput,
	WorkshopReviewSettingsResponse,
} from "@hype/contracts/workshop-reviews";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { toastError } from "@/components/commerce/use-api-error";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { formatDateTime } from "@/lib/format";
import { toast } from "@/lib/toast";

import { WORKSHOP_REVIEWS_KEY } from "./review-bits";

const PATH = "/api/admin/workshop-reviews/settings";
const KEY = [...WORKSHOP_REVIEWS_KEY, "settings"] as const;

/** A whole number from 1 to `max`, or null. */
function wholeNumber(text: string, max: number): number | null {
	const value = Number(text);
	return Number.isInteger(value) && value >= 1 && value <= max ? value : null;
}

function NumberField({
	hint,
	label,
	max,
	onChange,
	value,
}: {
	hint: string;
	label: string;
	max: number;
	onChange: (value: string) => void;
	value: string;
}) {
	const id = useId();
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Input
				id={id}
				inputMode="numeric"
				max={max}
				min={1}
				onChange={(e) => onChange(e.target.value)}
				required
				step={1}
				type="number"
				value={value}
			/>
			<FieldDescription>{hint}</FieldDescription>
		</Field>
	);
}

function SettingsEditor({ data }: { data: WorkshopReviewSettingsResponse }) {
	const id = useId();
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [percentText, setPercent] = useState(String(data.percent));
	const [minimumText, setMinimum] = useState(String(data.minimum));
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: (body: WorkshopReviewSettingsInput) =>
			api.put<WorkshopReviewSettingsResponse>(PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (next) => {
			attempt.reset();
			setReason("");
			queryClient.setQueryData(KEY, next);
			toast.success(
				`Saved. New votes need ${next.percent}% of the voters, at least ${next.minimum}.`
			);
		},
	});
	const percent = wholeNumber(percentText, 100);
	const minimum = wholeNumber(minimumText, STAFF_VOTE_LIMITS.maxMinimum);
	const trimmed = reason.trim();
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (percent && minimum) {
			save.mutate({ minimum, percent, reason: trimmed });
		}
	};
	const last = data.updatedAt
		? `Last changed ${formatDateTime(data.updatedAt)}.`
		: "Using the defaults.";
	return (
		<Panel>
			<PanelTitle
				hint={`${last} Open votes keep the rules they started with. Ban votes have their own rules.`}
				title="Vote rules (root)"
			/>
			<form className="mt-4 grid gap-4" onSubmit={submit}>
				<div className="grid gap-4 sm:grid-cols-2">
					<NumberField
						hint="Share of the staff who may vote that one side needs, rounded up."
						label="Votes needed (%)"
						max={100}
						onChange={setPercent}
						value={percentText}
					/>
					<NumberField
						hint="Fewest votes a side needs, whatever the share (never more than the voters)."
						label="Minimum votes"
						max={STAFF_VOTE_LIMITS.maxMinimum}
						onChange={setMinimum}
						value={minimumText}
					/>
				</div>
				<Field>
					<FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
					<Textarea
						id={`${id}-reason`}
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
					<Button
						busy={save.isPending}
						disabled={!(percent && minimum) || trimmed.length < 3}
						type="submit"
					>
						{save.isPending ? "Saving…" : "Save rules"}
					</Button>
				</div>
			</form>
		</Panel>
	);
}

/** How many votes decide it: a form for root, the same rules in words for others. */
export function WorkshopReviewSettingsForm({ canEdit }: { canEdit: boolean }) {
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<WorkshopReviewSettingsResponse>(PATH),
		queryKey: KEY,
	});
	return (
		<QueryState
			empty={null}
			error={firstLoadError({ data, error })}
			isEmpty={false}
			loading={isPending}
			onRetry={refetch}
			skeleton={<SkeletonList className="h-16" count={2} />}
		>
			{data && canEdit ? <SettingsEditor data={data} /> : null}
			{data && !canEdit ? (
				<Panel>
					<PanelTitle
						hint={`A side needs ${data.percent}% of the voters, at least ${data.minimum}. Whoever made it cannot vote. Root sets these rules.`}
						title="How a vote is decided"
					/>
				</Panel>
			) : null}
		</QueryState>
	);
}
