"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import { useMutation } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { FactoryOptions } from "../types";
import { errorMessage } from "../utils";
import type { PickedReward } from "./reward-picker";
import { RewardPicker } from "./reward-picker";

import { Field, toIso, toRewards } from "./shared";

export function CreateChallengeForm({ options }: { options: FactoryOptions }) {
	const [form, setForm] = useState({
		description: "",
		lawModuleId: options.modules[0]?.id ?? "",
		map: "",
		name: "",
		parameters: "",
		points: "10",
		setId: options.sets[0]?.id ?? "",
		unlockAt: "",
	});
	const [rewards, setRewards] = useState<PickedReward[]>([]);
	const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
		setForm((f) => ({ ...f, [key]: value }));
	const create = useMutation({
		mutationFn: () =>
			api.post<{ challenge: { name: string } }>(
				"/api/challenges/factory/challenges",
				{
					...form,
					points: Number(form.points) || 0,
					rewards: toRewards(rewards),
					unlockAt: toIso(form.unlockAt),
				}
			),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: ({ challenge }) => {
			toast.success(`Challenge “${challenge.name}” created`);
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
			<p className="text-muted-foreground text-sm">
				Create a challenge pack first.
			</p>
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
			<Field htmlFor="ch-set" label="Challenge pack">
				<NativeSelect
					id="ch-set"
					onChange={(e) => set("setId", e.target.value)}
					value={form.setId}
				>
					{options.sets.map((s) => (
						<option key={s.id} title={s.description} value={s.id}>
							{s.categoryName}: {s.name}
						</option>
					))}
				</NativeSelect>
			</Field>
			<Field
				hint="Which module detects progress for this challenge."
				htmlFor="ch-module"
				label="Challenge module"
			>
				<NativeSelect
					id="ch-module"
					onChange={(e) => set("lawModuleId", e.target.value)}
					value={form.lawModuleId}
				>
					{options.modules.map((m) => (
						<option key={m.id} title={m.description} value={m.id}>
							{m.code}
						</option>
					))}
				</NativeSelect>
			</Field>
			<div className="grid gap-3 sm:grid-cols-3">
				<Field
					hint="Times the action must be done."
					htmlFor="ch-points"
					label="Points"
				>
					<Input
						id="ch-points"
						min={1}
						onChange={(e) => set("points", e.target.value)}
						required
						type="number"
						value={form.points}
					/>
				</Field>
				<Field htmlFor="ch-params" label="Module parameters">
					<Input
						id="ch-params"
						onChange={(e) => set("parameters", e.target.value)}
						placeholder="scout,soldier,red!SELF,alive"
						value={form.parameters}
					/>
				</Field>
				<Field htmlFor="ch-map" label="Module map">
					<Input
						id="ch-map"
						onChange={(e) => set("map", e.target.value)}
						placeholder="mvm_decoy"
						value={form.map}
					/>
				</Field>
			</div>
			<Field
				hint="In UTC. Leave empty to unlock now."
				htmlFor="ch-unlock"
				label="Unlocks (UTC)"
			>
				<Input
					id="ch-unlock"
					onChange={(e) => set("unlockAt", e.target.value)}
					type="datetime-local"
					value={form.unlockAt}
				/>
			</Field>
			<Field label="Reward items">
				<RewardPicker
					maxQuantity={options.limits?.maxRewardQuantity}
					onChange={setRewards}
					value={rewards}
				/>
			</Field>
			<Button disabled={create.isPending} type="submit">
				Create challenge
			</Button>
		</form>
	);
}
