"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { DateField } from "@/components/core/date-field";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { zonePlace } from "@/lib/zone";

import type { FactoryOptions } from "../types";
import { errorMessage } from "../utils";
import {
	type Goal,
	goalBody,
	newGoal,
	ObjectiveFields,
} from "./objective-fields";
import { type PickedReward, RewardItems } from "./reward-items";

import { Field, toRewards } from "./shared";

export function CreateChallengeForm({ options }: { options: FactoryOptions }) {
	const [form, setForm] = useState({
		description: "",
		name: "",
		setId: "",
	});
	const [goal, setGoal] = useState<Goal>(() =>
		newGoal(options.modules[0]?.id ?? "")
	);
	const unlock = useZonedInput();
	const [rewards, setRewards] = useState<PickedReward[]>([]);
	// The first campaign until one is chosen, and when the chosen one is gone.
	const setId = (
		options.sets.find((s) => s.id === form.setId) ?? options.sets[0]
	)?.id;
	const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
		setForm((f) => ({ ...f, [key]: value }));
	const create = useMutation({
		mutationFn: () =>
			api.post<{ challenge: { name: string } }>(
				"/api/challenges/factory/challenges",
				{
					...form,
					setId,
					...goalBody(goal),
					rewards: toRewards(rewards),
					unlockAt: unlock.iso,
				}
			),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: ({ challenge }) => {
			toast.success(`Contract “${challenge.name}” created`);
			setForm((f) => ({ ...f, description: "", name: "" }));
			setRewards([]);
		},
	});
	const submit = (e: FormEvent) => {
		e.preventDefault();
		create.mutate();
	};
	if (options.sets.length === 0) {
		return (
			<p className="text-muted-foreground text-sm">Create a campaign first.</p>
		);
	}
	return (
		<form className="space-y-4" onSubmit={submit}>
			<div className="grid gap-3 sm:grid-cols-2">
				<Field htmlFor="ch-name" label="Name">
					<Input
						id="ch-name"
						onChange={(e) => set("name", e.target.value)}
						placeholder="Completionist"
						required
						value={form.name}
					/>
				</Field>
				<Field htmlFor="ch-desc" label="Description">
					<Input
						id="ch-desc"
						onChange={(e) => set("description", e.target.value)}
						placeholder="Finish 10 Successful Waves"
						value={form.description}
					/>
				</Field>
			</div>
			<Field htmlFor="ch-set" label="Campaign">
				<OptionSelect
					id="ch-set"
					onValueChange={(next) => set("setId", next)}
					options={options.sets.map((s) => ({
						label: `${s.categoryName}: ${s.name}`,
						title: s.description,
						value: s.id,
					}))}
					value={setId ?? ""}
				/>
			</Field>
			<ObjectiveFields
				goal={goal}
				modules={options.modules}
				onChange={setGoal}
			/>
			<Field
				hint="Leave empty to unlock now."
				htmlFor="ch-unlock"
				label={`Unlocks (${zonePlace(unlock.zone)})`}
			>
				<DateField
					id="ch-unlock"
					kind="datetime"
					onChange={unlock.onChange}
					value={unlock.value}
				/>
			</Field>
			<Field label="Reward items">
				<RewardItems
					maxQuantity={options.limits?.maxRewardQuantity}
					onChange={setRewards}
					value={rewards}
				/>
			</Field>
			<Button busy={create.isPending} type="submit">
				Create contract
			</Button>
		</form>
	);
}
