"use client";

import {
	MANIAC_LIMITS,
	MANIAC_SETTINGS_PATH,
	type ManiacAdmin as ManiacAdminData,
	type ManiacSettingsInput,
} from "@hype/contracts/maniac";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";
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

import {
	MANIAC_FIELDS,
	type ManiacField,
	settingsOf,
	typedOf,
} from "./maniac-form-model";
import { ManiacPreviewList } from "./maniac-preview";

const KEY = ["admin", "titles", "maniacs"] as const;

function NumberField({
	field,
	onChange,
	value,
}: {
	field: ManiacField;
	onChange: (text: string) => void;
	value: string;
}) {
	const { max, min } = MANIAC_LIMITS[field.name];
	const id = `maniac-${field.name}`;
	return (
		<Field>
			<FieldLabel htmlFor={id}>{field.label}</FieldLabel>
			<Input
				id={id}
				inputMode="numeric"
				max={max}
				min={min}
				onChange={(e) => onChange(e.target.value)}
				required
				step={1}
				type="number"
				value={value}
			/>
			<FieldDescription>
				{field.hint} {min} to {max}.
			</FieldDescription>
		</Field>
	);
}

function NumbersEditor({ data }: { data: ManiacAdminData }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [enabled, setEnabled] = useState(data.settings.enabled);
	const [typed, setTyped] = useState(() => typedOf(data.settings));
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: (body: ManiacSettingsInput) =>
			api.put<ManiacAdminData>(MANIAC_SETTINGS_PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			setReason("");
			setEnabled(res.settings.enabled);
			setTyped(typedOf(res.settings));
			queryClient.setQueryData(KEY, res);
			toast.success("Saved. The titles move with the next daily run.");
		},
	});
	const settings = settingsOf(typed, enabled);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (settings) {
			save.mutate({ ...settings, reason: reason.trim() });
		}
	};
	return (
		<Panel>
			<PanelTitle
				hint={`${
					data.updatedAt
						? `Last changed ${formatDateTime(data.updatedAt)}.`
						: "Using the defaults."
				} The titles move once a day, at 00:20 UTC.`}
				title="Numbers"
			/>
			<form className="mt-4 grid gap-4" onSubmit={submit}>
				<div className="flex items-start justify-between gap-4">
					<div className="grid min-w-0 gap-1">
						<FieldLabel htmlFor="maniac-enabled">Give the titles</FieldLabel>
						<FieldDescription>
							Off: nobody gains or loses a Maniac title. Active time is counted
							either way. On: the bot also makes the Discord roles and posts the
							new Maniacs once a week.
						</FieldDescription>
					</div>
					<Switch
						checked={enabled}
						id="maniac-enabled"
						onCheckedChange={setEnabled}
					/>
				</div>
				<div className="grid gap-4 sm:grid-cols-2">
					{MANIAC_FIELDS.map((field) => (
						<NumberField
							field={field}
							key={field.name}
							onChange={(text) =>
								setTyped((now) => ({ ...now, [field.name]: text }))
							}
							value={typed[field.name]}
						/>
					))}
				</div>
				<Field>
					<FieldLabel htmlFor="maniac-reason">Reason</FieldLabel>
					<Textarea
						id="maniac-reason"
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
						disabled={settings === null || reason.trim().length < 3}
						type="submit"
					>
						{save.isPending ? "Saving…" : "Save numbers"}
					</Button>
				</div>
			</form>
		</Panel>
	);
}

/** The Maniac title numbers, and who they would reach today (#779). */
export function ManiacAdmin() {
	const query = useQuery({
		queryFn: () => api.get<ManiacAdminData>(MANIAC_SETTINGS_PATH),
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
			{query.data ? (
				<div className="space-y-5">
					<ManiacPreviewList data={query.data} />
					<NumbersEditor data={query.data} />
				</div>
			) : null}
		</QueryState>
	);
}
