"use client";

import {
	FORUM_ARCHIVE,
	type ForumSettingsInput,
	type ForumSettingsResponse,
} from "@hype/contracts/forum-archive";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";

import { toastError } from "@/components/commerce/use-api-error";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { wholeIn } from "@/components/hire/hire-model";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { LoadError } from "../kit/load-error";
import { Panel } from "../kit/surface";
import { FORUM_KEY, FORUM_STAFF_API } from "./forum-shared";

const PATH = `${FORUM_STAFF_API}/settings`;
const KEY = [...FORUM_KEY, "settings"] as const;

const ruleWords = (days: number) =>
	days === 0
		? "Threads are only archived by hand."
		: `Threads with no reply for ${days} ${days === 1 ? "day" : "days"} are archived every night. Pinned threads stay.`;

function AgeEditor({ days }: { days: number }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [text, setText] = useState(String(days));
	const [asking, setAsking] = useState(false);
	const save = useMutation({
		mutationFn: (body: ForumSettingsInput) =>
			api.put<ForumSettingsResponse>(PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			setText(String(res.archiveDays));
			queryClient.setQueryData(KEY, res);
			toast.success("Saved.");
		},
	});
	const next = wholeIn(text, 0, FORUM_ARCHIVE.maxDays);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (next !== null) {
			setAsking(true);
		}
	};
	return (
		<form className="flex items-end gap-2" onSubmit={submit}>
			<div className="space-y-1.5">
				<label className="font-medium text-sm" htmlFor="forum-archive-days">
					Archive after days
				</label>
				<Input
					className="w-28"
					id="forum-archive-days"
					inputMode="numeric"
					max={FORUM_ARCHIVE.maxDays}
					min={0}
					onChange={(e) => setText(e.target.value)}
					required
					step={1}
					type="number"
					value={text}
				/>
			</div>
			<Button
				busy={save.isPending}
				disabled={next === null || next === days}
				type="submit"
			>
				Save
			</Button>
			<ReasonDialog
				confirmLabel="Save"
				description={`${ruleWords(next ?? days)} The reason is saved in the staff log.`}
				onConfirm={(reason) =>
					next === null
						? undefined
						: save.mutateAsync({ archiveDays: next, reason })
				}
				onOpenChange={setAsking}
				open={asking}
				title="Change the archive age?"
			/>
		</form>
	);
}

/** The age rule of the archive (#451): a number for admins, words for others. */
export function ArchiveAge({ canEdit }: { canEdit: boolean }) {
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<ForumSettingsResponse>(PATH),
		queryKey: KEY,
	});
	if (error && !data) {
		return (
			<LoadError
				error={error}
				onRetry={() => refetch()}
				title="Could not load the archive age"
			/>
		);
	}
	return (
		<Panel className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
			{data ? (
				<p className="min-w-0 max-w-prose text-muted-foreground text-sm">
					{ruleWords(data.archiveDays)}
					{canEdit ? " 0 turns this off." : null}
				</p>
			) : (
				<Skeleton className="h-5 w-72 max-w-full" />
			)}
			{data && canEdit ? <AgeEditor days={data.archiveDays} /> : null}
		</Panel>
	);
}
