"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { FactoryOptions } from "../types";
import { errorMessage } from "../utils";
import type { PickedReward } from "./reward-picker";
import { RewardPicker } from "./reward-picker";

import { Field, OPTIONS_KEY, SELECT_CLASS, toIso, toRewards } from "./shared";

export function CreateSetForm({ options }: { options: FactoryOptions }) {
	const queryClient = useQueryClient();
	const [form, setForm] = useState({
		categoryId: options.categories[0]?.id ?? "",
		code: "",
		description: "",
		expiresAt: "",
		name: "",
		requirementSetIds: [] as string[],
		rewardRequirement: "0",
		unlockAt: "",
		uses: options.limits?.maxUses ? "1" : "0",
	});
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
					expiresAt: toIso(form.expiresAt),
					name: form.name,
					requirementSetIds: form.requirementSetIds,
					rewardRequirement: Number(form.rewardRequirement) || 0,
					rewards: toRewards(rewards),
					unlockAt: toIso(form.unlockAt),
					uses: Number(form.uses) || 0,
				}
			),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async ({ set: created }) => {
			toast.success(`Pack “${created.name}” created`, {
				description: created.enabled
					? "It is live now."
					: "Root packs start disabled — enable it below.",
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
					hint="Challenges needed for the set bonus: 0 = all, -1 = no set rewards, N = any N."
					htmlFor="set-req"
					label="Set reward requirements"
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
			<Field htmlFor="set-category" label="Challenge group">
				<NativeSelect
					id="set-category"
					onChange={(e) => set("categoryId", e.target.value)}
					value={form.categoryId}
				>
					{options.categories.map((c) => (
						<option key={c.id} title={c.description} value={c.id}>
							{c.name}
						</option>
					))}
				</NativeSelect>
			</Field>
			<div className="grid gap-3 sm:grid-cols-2">
				<Field
					hint="In UTC. Leave empty to unlock now."
					htmlFor="set-unlock"
					label="Unlocks (UTC)"
				>
					<Input
						id="set-unlock"
						onChange={(e) => set("unlockAt", e.target.value)}
						type="datetime-local"
						value={form.unlockAt}
					/>
				</Field>
				<Field
					hint="In UTC. Leave empty to never expire."
					htmlFor="set-expire"
					label="Expires (UTC)"
				>
					<Input
						id="set-expire"
						onChange={(e) => set("expiresAt", e.target.value)}
						type="datetime-local"
						value={form.expiresAt}
					/>
				</Field>
			</div>
			{options.isRoot ? (
				<Field
					hint="Packs players must complete before this one can be unlocked."
					htmlFor="set-requirements"
					label="Unlock requirements"
				>
					<select
						className={`${SELECT_CLASS} h-28`}
						id="set-requirements"
						multiple
						onChange={(e) =>
							set(
								"requirementSetIds",
								[...e.target.selectedOptions].map((o) => o.value)
							)
						}
						value={form.requirementSetIds}
					>
						{options.sets.map((s) => (
							<option key={s.id} value={s.id}>
								{s.categoryName}: {s.name}
							</option>
						))}
					</select>
				</Field>
			) : null}
			<Field
				hint="Awarded when the set reward requirement is fulfilled."
				label="Set reward items"
			>
				<RewardPicker
					maxQuantity={options.limits?.maxRewardQuantity}
					onChange={setRewards}
					value={rewards}
				/>
			</Field>
			<Button disabled={create.isPending || !form.categoryId} type="submit">
				Create pack
			</Button>
		</form>
	);
}
