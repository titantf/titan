"use client";

// Staff settings of contracts that shape the hub and the game: the side
// contract cap per day, and how one contract plays (giver, stars, time
// limit, score goal, category, class rank, level gate). Every save carries a
// reason for the staff log.
import {
	CLASS_TIERS,
	CONTRACT_CATEGORIES,
} from "@hype/contracts/contract-time";
import type {
	ContractMeta,
	ContractsSettings,
} from "@hype/contracts/contracts-hub";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { NativeSelect } from "@hype/ui/components/native-select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useState } from "react";
import { TIERS } from "@/components/contracts-hub/kind-meta";
import { QueryView } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { Section } from "./section";

const BASE = "/api/progression/admin/contracts";

/** Layout only: a contract's game settings, never shown. */
const SAMPLE_META: ContractMeta = {
	author: "The Administrator",
	category: "job",
	level: 3,
	minLevel: 0,
	scoreGoal: 0,
	tier: null,
	timeLimitSeconds: 7 * 86_400,
};

const CATEGORY_LABEL: Record<ContractMeta["category"], string> = {
	class: "Class (ranked, level gate)",
	job: "Job (the restocking board)",
	side: "Side (no fees, daily cap)",
};

const failed = (error: unknown) =>
	toast.error(error instanceof ApiError ? error.message : "Request failed");

function Field({
	id,
	label,
	children,
}: {
	id: string;
	label: string;
	children: ReactNode;
}) {
	return (
		<div className="space-y-1">
			<Label htmlFor={id}>{label}</Label>
			{children}
		</div>
	);
}

/** The side contract cap: how many a player may start per UTC day. */
export function ContractsConfigCard() {
	const queryClient = useQueryClient();
	const query = useQuery({
		queryFn: () => api.get<ContractsSettings>(`${BASE}/config`),
		queryKey: ["contracts-config"],
	});
	const [draft, setDraft] = useState<{ reason: string; sidePerDay: string }>({
		reason: "",
		sidePerDay: "",
	});
	const save = useMutation({
		mutationFn: (body: { reason: string; sidePerDay: number }) =>
			api.put<ContractsSettings>(`${BASE}/config`, body),
		meta: { silent: true },
		onError: failed,
		onSuccess: async () => {
			toast.success("Contract settings saved");
			setDraft({ reason: "", sidePerDay: "" });
			await queryClient.invalidateQueries({ queryKey: ["contracts-config"] });
		},
	});
	const current = query.data?.sidePerDay;
	return (
		<Section
			description="Side contracts have no drop or late fee, so a daily cap keeps them a side dish. The count starts again at 00:00 UTC."
			title="Side contracts per day"
		>
			<form
				className="flex flex-wrap items-end gap-3 p-3"
				onSubmit={(event) => {
					event.preventDefault();
					save.mutate({
						reason: draft.reason,
						sidePerDay: Number(draft.sidePerDay || current),
					});
				}}
			>
				<Field id="side-per-day" label="Per player and day">
					<Input
						className="w-28"
						id="side-per-day"
						max={100}
						min={0}
						onChange={(e) => setDraft({ ...draft, sidePerDay: e.target.value })}
						placeholder={current === undefined ? "" : String(current)}
						type="number"
						value={draft.sidePerDay}
					/>
				</Field>
				<Field id="side-reason" label="Reason">
					<Input
						className="w-64"
						id="side-reason"
						minLength={3}
						onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
						required
						value={draft.reason}
					/>
				</Field>
				<Button
					disabled={save.isPending || !draft.sidePerDay}
					size="sm"
					type="submit"
				>
					Save
				</Button>
			</form>
		</Section>
	);
}

function MetaForm({
	contractId,
	initial,
	onDone,
}: {
	contractId: string;
	initial: ContractMeta;
	onDone: () => void;
}) {
	const queryClient = useQueryClient();
	const [meta, setMeta] = useState(initial);
	const [reason, setReason] = useState("");
	const set = (patch: Partial<ContractMeta>) =>
		setMeta((m) => ({ ...m, ...patch }));
	const save = useMutation({
		mutationFn: () =>
			api.put<ContractMeta>(`${BASE}/${contractId}/meta`, { meta, reason }),
		meta: { silent: true },
		onError: failed,
		onSuccess: async () => {
			toast.success("Contract game settings saved");
			await queryClient.invalidateQueries({
				queryKey: ["contract-meta", contractId],
			});
			onDone();
		},
	});
	const number =
		(key: keyof ContractMeta) => (e: { target: { value: string } }) =>
			set({ [key]: Number(e.target.value) } as Partial<ContractMeta>);
	return (
		<form
			className="grid gap-3 sm:grid-cols-2"
			onSubmit={(event) => {
				event.preventDefault();
				save.mutate();
			}}
		>
			<Field id="meta-category" label="Category">
				<NativeSelect
					id="meta-category"
					onChange={(e) => {
						const category = e.target.value as ContractMeta["category"];
						set({ category, tier: category === "class" ? meta.tier : null });
					}}
					value={meta.category}
				>
					{CONTRACT_CATEGORIES.map((c) => (
						<option key={c} value={c}>
							{CATEGORY_LABEL[c]}
						</option>
					))}
				</NativeSelect>
			</Field>
			<Field id="meta-tier" label="Rank (class contracts)">
				<NativeSelect
					disabled={meta.category !== "class"}
					id="meta-tier"
					onChange={(e) =>
						set({ tier: (e.target.value || null) as ContractMeta["tier"] })
					}
					value={meta.tier ?? ""}
				>
					<option value="">No rank</option>
					{CLASS_TIERS.map((t) => (
						<option key={t} value={t}>
							{TIERS[t].name}
						</option>
					))}
				</NativeSelect>
			</Field>
			<Field id="meta-author" label="Giver">
				<Input
					id="meta-author"
					maxLength={64}
					onChange={(e) => set({ author: e.target.value })}
					value={meta.author}
				/>
			</Field>
			<Field id="meta-level" label="Stars (0 to 5)">
				<Input
					id="meta-level"
					max={5}
					min={0}
					onChange={number("level")}
					type="number"
					value={meta.level}
				/>
			</Field>
			<Field id="meta-hours" label="Time limit (hours)">
				<Input
					id="meta-hours"
					max={8760}
					min={1}
					onChange={(e) =>
						set({ timeLimitSeconds: Math.round(Number(e.target.value) * 3600) })
					}
					step="any"
					type="number"
					value={meta.timeLimitSeconds / 3600}
				/>
			</Field>
			<Field id="meta-min-level" label="Player level needed (0: none)">
				<Input
					id="meta-min-level"
					max={1000}
					min={0}
					onChange={number("minLevel")}
					type="number"
					value={meta.minLevel}
				/>
			</Field>
			<Field id="meta-score" label="Score goal in CP (0: task contract)">
				<Input
					id="meta-score"
					min={0}
					onChange={number("scoreGoal")}
					type="number"
					value={meta.scoreGoal}
				/>
			</Field>
			<Field id="meta-reason" label="Reason">
				<Input
					id="meta-reason"
					minLength={3}
					onChange={(e) => setReason(e.target.value)}
					required
					value={reason}
				/>
			</Field>
			<div className="flex justify-end sm:col-span-2">
				<Button disabled={save.isPending} type="submit">
					Save
				</Button>
			</div>
		</form>
	);
}

/** How one contract plays in game, in a dialog. */
export function ContractMetaDialog({
	contractId,
	name,
	onOpenChange,
}: {
	contractId: string;
	name: string;
	onOpenChange: (open: boolean) => void;
}) {
	const query = useQuery({
		queryFn: () => api.get<ContractMeta>(`${BASE}/${contractId}/meta`),
		queryKey: ["contract-meta", contractId],
	});
	return (
		<Dialog onOpenChange={onOpenChange} open>
			<DialogContent className="sm:max-w-xl">
				<DialogHeader>
					<DialogTitle>Game settings of {name}</DialogTitle>
					<DialogDescription>
						Runs already started keep the category they were taken with.
					</DialogDescription>
				</DialogHeader>
				<QueryView
					data={query.data}
					error={query.error}
					label="Loading the game settings"
					loading={query.isPending}
					onRetry={() => query.refetch()}
					sample={SAMPLE_META}
				>
					{(meta, isSample) => (
						<MetaForm
							contractId={contractId}
							initial={meta}
							key={isSample ? "sample" : query.dataUpdatedAt}
							onDone={() => onOpenChange(false)}
						/>
					)}
				</QueryView>
			</DialogContent>
		</Dialog>
	);
}
