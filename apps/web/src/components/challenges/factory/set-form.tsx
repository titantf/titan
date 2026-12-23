"use client";

import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { zonePlace } from "@/lib/zone";

import type { FactoryOptions } from "../types";
import { errorMessage } from "../utils";
import { type PickedReward, RewardItems } from "./reward-items";

import { Field, OPTIONS_KEY, toRewards } from "./shared";

/** Tick the campaigns that come before this one. */
function RequiredSets({
	onChange,
	sets,
	value,
}: {
	onChange: (ids: string[]) => void;
	sets: FactoryOptions["sets"];
	value: string[];
}) {
	return (
		<fieldset className="space-y-1.5">
			<legend className="font-medium text-sm leading-none">
				Unlock requirements
			</legend>
			<div className="max-h-44 overflow-y-auto rounded-lg bg-input p-1">
				{sets.map((s) => (
					<label
						className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-accent"
						htmlFor={`set-requirement-${s.id}`}
						key={s.id}
					>
						<Checkbox
							checked={value.includes(s.id)}
							id={`set-requirement-${s.id}`}
							onCheckedChange={(on) =>
								onChange(
									on ? [...value, s.id] : value.filter((id) => id !== s.id)
								)
							}
						/>
						{s.categoryName}: {s.name}
					</label>
				))}
			</div>
			<p className="text-muted-foreground text-xs">
				Campaigns players must finish before this one unlocks.
			</p>
		</fieldset>
	);
}

export function CreateSetForm({ options }: { options: FactoryOptions }) {
	const queryClient = useQueryClient();
	const [form, setForm] = useState({
		categoryId: options.categories[0]?.id ?? "",
		code: "",
		description: "",
		name: "",
		requirementSetIds: [] as string[],
		rewardRequirement: "0",
		uses: options.limits?.maxUses ? "1" : "0",
	});
	const unlock = useZonedInput();
	const expiry = useZonedInput();
	const [rewards, setRewards] = useState<PickedReward[]>([]);
	const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
		setForm((f) => ({ ...f, [key]: value }));
	const create = useMutation({
		mutationFn: () =>
			api.post<{ set: { enabled: boolean; name: string } }>(
				"/api/challenges/factory/sets",
				{
					categoryId: form.categoryId,
					code: form.code,
					description: form.description,
					expiresAt: expiry.iso,
					name: form.name,
					requirementSetIds: form.requirementSetIds,
					rewardRequirement: Number(form.rewardRequirement) || 0,
					rewards: toRewards(rewards),
					unlockAt: unlock.iso,
					uses: Number(form.uses) || 0,
				}
			),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async ({ set: created }) => {
			toast.success(`Campaign “${created.name}” created`, {
				description: created.enabled
					? "It is live now."
					: "Root campaigns start disabled — enable it below.",
			});
			setForm((f) => ({ ...f, code: "", description: "", name: "" }));
			setRewards([]);
			await queryClient.invalidateQueries({ queryKey: OPTIONS_KEY });
		},
	});
	const submit = (e: FormEvent) => {
		e.preventDefault();
		create.mutate();
	};
	return (
		<form className="space-y-4" onSubmit={submit}>
			<div className="grid gap-3 sm:grid-cols-3">
				<Field htmlFor="set-name" label="Name">
					<Input
						id="set-name"
						onChange={(e) => set("name", e.target.value)}
						placeholder="God of Fire"
						required
						value={form.name}
					/>
				</Field>
				<Field
					hint="Players use this code at the event. Unique per event."
					htmlFor="set-code"
					label={options.isRoot ? "Event code (optional)" : "Event code"}
				>
					<Input
						id="set-code"
						onChange={(e) => set("code", e.target.value)}
						placeholder="FUNEVENT"
						required={!options.isRoot}
						value={form.code}
					/>
				</Field>
				<Field
					hint={
						options.limits?.maxUses
							? `Maximum number of players that can redeem it (1–${options.limits.maxUses}).`
							: "Maximum number of players that can redeem it. 0 = unlimited."
					}
					htmlFor="set-uses"
					label="Maximum uses"
				>
					<Input
						id="set-uses"
						max={options.limits?.maxUses ?? undefined}
						min={options.limits?.maxUses ? 1 : 0}
						onChange={(e) => set("uses", e.target.value)}
						type="number"
						value={form.uses}
					/>
				</Field>
			</div>
			<div className="grid gap-3 sm:grid-cols-2">
				<Field
					hint="Optional, but recommended."
					htmlFor="set-desc"
					label="Description"
				>
					<Textarea
						id="set-desc"
						onChange={(e) => set("description", e.target.value)}
						placeholder="Thank you for joining the event!"
						value={form.description}
					/>
				</Field>
				<Field
					hint="Contracts needed for the campaign bonus: 0 = all, -1 = no campaign rewards, N = any N."
					htmlFor="set-req"
					label="Campaign reward requirements"
				>
					<Input
						id="set-req"
						min={-1}
						onChange={(e) => set("rewardRequirement", e.target.value)}
						type="number"
						value={form.rewardRequirement}
					/>
				</Field>
			</div>
			<Field htmlFor="set-category" label="Campaign group">
				<OptionSelect
					id="set-category"
					onValueChange={(next) => set("categoryId", next)}
					options={options.categories.map((c) => ({
						label: c.name,
						title: c.description,
						value: c.id,
					}))}
					value={form.categoryId}
				/>
			</Field>
			<div className="grid gap-3 sm:grid-cols-2">
				<Field
					hint="Leave empty to unlock now."
					htmlFor="set-unlock"
					label={`Unlocks (${zonePlace(unlock.zone)})`}
				>
					<Input
						id="set-unlock"
						onChange={(e) => unlock.onChange(e.target.value)}
						type="datetime-local"
						value={unlock.value}
					/>
				</Field>
				<Field
					hint="Leave empty to never expire."
					htmlFor="set-expire"
					label={`Expires (${zonePlace(expiry.zone)})`}
				>
					<Input
						id="set-expire"
						onChange={(e) => expiry.onChange(e.target.value)}
						type="datetime-local"
						value={expiry.value}
					/>
				</Field>
			</div>
			{options.isRoot ? (
				<RequiredSets
					onChange={(ids) => set("requirementSetIds", ids)}
					sets={options.sets}
					value={form.requirementSetIds}
				/>
			) : null}
			<Field
				hint="Awarded when the campaign reward requirement is met."
				label="Campaign reward items"
			>
				<RewardItems
					maxQuantity={options.limits?.maxRewardQuantity}
					onChange={setRewards}
					value={rewards}
				/>
			</Field>
			<Button disabled={create.isPending || !form.categoryId} type="submit">
				Create campaign
			</Button>
		</form>
	);
}
