"use client";

import type {
	HireSettingsInput,
	HireSettingsResponse,
} from "@hype/contracts/hire";
import { HIRE_LIMITS } from "@hype/contracts/hire-rules";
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
import { formatDateTime } from "@/lib/format";
import { toast } from "@/lib/toast";

import { wholeIn } from "./hire-model";

const PATH = "/api/hire/admin/settings";
const KEY = ["admin", "hire", "settings"] as const;

function FeeEditor({ data }: { data: HireSettingsResponse }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [fee, setFee] = useState(String(data.feePercent));
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: (body: HireSettingsInput) =>
			api.put<HireSettingsResponse>(PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			setReason("");
			setFee(String(res.feePercent));
			queryClient.setQueryData(KEY, res);
			toast.success(`Saved. The fee is ${res.feePercent}%.`);
		},
	});
	const feePercent = wholeIn(fee, 0, HIRE_LIMITS.maxFeePercent);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (feePercent !== null) {
			save.mutate({ feePercent, reason: reason.trim() });
		}
	};
	return (
		<Panel>
			<PanelTitle
				hint={`${
					data.updatedAt
						? `Last changed ${formatDateTime(data.updatedAt)}.`
						: "Using the default."
				} Jobs already asked for keep the fee both players saw.`}
				title="Fee (root)"
			/>
			<form className="mt-4 grid gap-4" onSubmit={submit}>
				<Field>
					<FieldLabel htmlFor="hire-feePercent">Fee in percent</FieldLabel>
					<Input
						id="hire-feePercent"
						inputMode="numeric"
						max={HIRE_LIMITS.maxFeePercent}
						min={0}
						onChange={(e) => setFee(e.target.value)}
						required
						step={1}
						type="number"
						value={fee}
					/>
					<FieldDescription>
						Taken out of what the target earned, never from a refund. 0 to{" "}
						{HIRE_LIMITS.maxFeePercent}.
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor="hire-settings-reason">Reason</FieldLabel>
					<Textarea
						id="hire-settings-reason"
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
						disabled={feePercent === null || reason.trim().length < 3}
						type="submit"
					>
						{save.isPending ? "Saving…" : "Save fee"}
					</Button>
				</div>
			</form>
		</Panel>
	);
}

/** The hire fee: a form for root, words for others. */
export function HireFeeForm({ canEdit }: { canEdit: boolean }) {
	const query = useQuery({
		queryFn: () => api.get<HireSettingsResponse>(PATH),
		queryKey: KEY,
	});
	return (
		<QueryState
			empty={null}
			error={firstLoadError(query)}
			isEmpty={false}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<SkeletonList className="h-16" count={1} />}
		>
			{query.data && canEdit ? <FeeEditor data={query.data} /> : null}
			{query.data && !canEdit ? (
				<Panel>
					<PanelTitle
						hint={`The site keeps ${query.data.feePercent}% of what a target earned. Root sets it.`}
						title="Fee"
					/>
				</Panel>
			) : null}
		</QueryState>
	);
}
