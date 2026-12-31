"use client";

// Staff settings of contracts that shape the hub and the game: the side
// contract cap per day, and how one contract plays (giver, stars, time
// limit, score goal, category, class rank, level gate). Every save carries a
// reason for the staff log.
import {
	COMMUNITY_MULTIPLIER_LIMIT,
	COMMUNITY_MULTIPLIER_STEP,
} from "@hype/contracts/community-rewards";
import {
	ENTRY_FEE_CURRENCIES,
	ENTRY_FEE_MAX,
	type EntryFee,
} from "@hype/contracts/contract-entry-fee";
import {
	CLASS_TIERS,
	CONTRACT_CATEGORIES,
} from "@hype/contracts/contract-time";
import type {
	ContractMeta,
	ContractsSettings,
} from "@hype/contracts/contracts-hub-staff";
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
import { OptionSelect } from "@hype/ui/components/option-select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { TIERS } from "@/components/contracts-hub/kind-meta";
import { QueryError, QueryView } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { useOpenForm } from "./open-form";
import { Section } from "./section";

const BASE = "/api/progression/admin/contracts";

/** Layout only: a contract's game settings, never shown. */
const SAMPLE_META: ContractMeta = {
	author: "The Administrator",
	category: "job",
	entryFee: null,
	level: 3,
	minLevel: 0,
	scoreGoal: 0,
	tier: null,
	timeLimitSeconds: 7 * 86_400,
};

const CATEGORY_LABEL: Record<ContractMeta["category"], string> = {
	class: "Class (ranked, level gate)",
	job: "Bounty (the restocking board)",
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

/**
 * How many contracts at once and side contracts per UTC day (#1858), and the
 * range of the community week's reward multiplier (#148).
 */
const SETTINGS = [
	{ key: "places", label: "Contracts at a time", max: 8, min: 1, step: 1 },
	{ key: "placesPlus", label: "With Titan+", max: 8, min: 1, step: 1 },
	{
		key: "sidePerDay",
		label: "Side contracts per day",
		max: 100,
		min: 0,
		step: 1,
	},
	{
		key: "communityMultiplierMin",
		label: "Community rewards from x",
		max: COMMUNITY_MULTIPLIER_LIMIT,
		min: 1,
		step: COMMUNITY_MULTIPLIER_STEP,
	},
	{
		key: "communityMultiplierMax",
		label: "Community rewards to x",
		max: COMMUNITY_MULTIPLIER_LIMIT,
		min: 1,
		step: COMMUNITY_MULTIPLIER_STEP,
	},
] as const satisfies readonly {
	key: keyof ContractsSettings;
	label: string;
	max: number;
	min: number;
	step: number;
}[];

const NO_DRAFT = {
	communityMultiplierMax: "",
	communityMultiplierMin: "",
	places: "",
	placesPlus: "",
	sidePerDay: "",
};

export function ContractsConfigCard() {
	const queryClient = useQueryClient();
	const query = useQuery({
		queryFn: () => api.get<ContractsSettings>(`${BASE}/config`),
		queryKey: ["contracts-config"],
	});
	const [draft, setDraft] = useState(NO_DRAFT);
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: (body: Partial<ContractsSettings> & { reason: string }) =>
			api.put<ContractsSettings>(`${BASE}/config`, body),
		meta: { silent: true },
		onError: failed,
		onSuccess: (saved) => {
			toast.success("Contract settings saved");
			queryClient.setQueryData(["contracts-config"], saved);
			setDraft(NO_DRAFT);
			setReason("");
			queryClient.invalidateQueries({ queryKey: ["contracts-config"] });
		},
	});
	const filled = SETTINGS.filter(({ key }) => draft[key] !== "");
	// The boxes show the numbers in use: without them they would look unset.
	if (query.isError && !query.data) {
		return (
			<Section title="Contract limits">
				<div className="p-3">
					<QueryError error={query.error} onRetry={() => query.refetch()} />
				</div>
			</Section>
		);
	}
	return (
		<Section
			description="How many contracts a player holds at once (Market, Side Hustle, Elite and guild picks together) and how many side contracts they can take a day. A lower number never takes a contract away. The daily count starts again at 00:00 UTC. Each new community week rolls one reward multiplier in this range, in steps of 0.5; a week that has started keeps its own."
			title="Contract limits"
		>
			<form
				className="flex flex-wrap items-end gap-3 p-3"
				onSubmit={(event) => {
					event.preventDefault();
					save.mutate({
						...Object.fromEntries(
							filled.map(({ key }) => [key, Number(draft[key])])
						),
						reason,
					});
				}}
			>
				{SETTINGS.map(({ key, label, max, min, step }) => (
					<Field id={`contracts-${key}`} key={key} label={label}>
						<Input
							className="w-28"
							id={`contracts-${key}`}
							max={max}
							min={min}
							onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
							placeholder={String(query.data?.[key] ?? "")}
							step={step}
							type="number"
							value={draft[key]}
						/>
					</Field>
				))}
				<Field id="contracts-reason" label="Reason">
					<Input
						className="w-64"
						id="contracts-reason"
						minLength={3}
						onChange={(e) => setReason(e.target.value)}
						required
						value={reason}
					/>
				</Field>
				<Button
					busy={save.isPending}
					disabled={filled.length === 0}
					size="sm"
					type="submit"
				>
					Save
				</Button>
			</form>
		</Section>
	);
}

const CURRENCY_LABEL: Record<EntryFee["currency"], string> = {
	credits: "Credits",
	gems: "Gems",
};

/**
 * The entry fee (#214): a price and its currency, 0 for none. Credits are
 * typed in whole credits and kept in cents. Players who took the contract
 * already are not touched by a change.
 */
function EntryFeeFields({
	fee,
	onChange,
}: {
	fee: EntryFee | null;
	onChange: (fee: EntryFee | null) => void;
}) {
	const [currency, setCurrency] = useState(fee?.currency ?? "credits");
	const [amount, setAmount] = useState(
		String(fee?.currency === "credits" ? fee.amount / 100 : (fee?.amount ?? 0))
	);
	const change = (nextAmount: string, nextCurrency: EntryFee["currency"]) => {
		setAmount(nextAmount);
		setCurrency(nextCurrency);
		const units = Math.round(
			Number(nextAmount) * (nextCurrency === "credits" ? 100 : 1)
		);
		onChange(units > 0 ? { amount: units, currency: nextCurrency } : null);
	};
	return (
		<>
			<Field id="meta-fee" label="Entry fee (0: none)">
				<Input
					id="meta-fee"
					max={currency === "credits" ? ENTRY_FEE_MAX / 100 : ENTRY_FEE_MAX}
					min={0}
					onChange={(e) => change(e.target.value, currency)}
					step={currency === "credits" ? 0.01 : 1}
					type="number"
					value={amount}
				/>
			</Field>
			<Field id="meta-fee-currency" label="Entry fee currency">
				<OptionSelect
					id="meta-fee-currency"
					onValueChange={(next) => change(amount, next as EntryFee["currency"])}
					options={ENTRY_FEE_CURRENCIES.map((c) => ({
						label: CURRENCY_LABEL[c],
						value: c,
					}))}
					value={currency}
				/>
			</Field>
		</>
	);
}

const asLoaded = (meta: ContractMeta) => meta;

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
	const { base, change, value: meta } = useOpenForm(initial, asLoaded);
	const [reason, setReason] = useState("");
	const set = (patch: Partial<ContractMeta>) =>
		change((m) => ({ ...m, ...patch }));
	const save = useMutation({
		mutationFn: () =>
			api.put<ContractMeta>(`${BASE}/${contractId}/meta`, { meta, reason }),
		meta: { silent: true },
		onError: failed,
		onSuccess: (saved) => {
			toast.success("Contract game settings saved");
			queryClient.setQueryData(["contract-meta", contractId], saved);
			queryClient.invalidateQueries({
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
				<OptionSelect
					id="meta-category"
					onValueChange={(next) => {
						const category = next as ContractMeta["category"];
						set({ category, tier: category === "class" ? meta.tier : null });
					}}
					options={CONTRACT_CATEGORIES.map((c) => ({
						label: CATEGORY_LABEL[c],
						value: c,
					}))}
					value={meta.category}
				/>
			</Field>
			<Field id="meta-tier" label="Rank (class contracts)">
				<OptionSelect
					disabled={meta.category !== "class"}
					id="meta-tier"
					onValueChange={(next) =>
						set({ tier: (next || null) as ContractMeta["tier"] })
					}
					options={[
						{ label: "No rank", value: "" },
						...CLASS_TIERS.map((t) => ({ label: TIERS[t].name, value: t })),
					]}
					value={meta.tier ?? ""}
				/>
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
			<EntryFeeFields
				fee={meta.entryFee ?? null}
				// Its own text starts again only with other saved settings.
				key={JSON.stringify(base.entryFee ?? null)}
				onChange={(entryFee) => set({ entryFee })}
			/>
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
				<Button busy={save.isPending} type="submit">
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
							key={isSample ? "sample" : contractId}
							onDone={() => onOpenChange(false)}
						/>
					)}
				</QueryView>
			</DialogContent>
		</Dialog>
	);
}
