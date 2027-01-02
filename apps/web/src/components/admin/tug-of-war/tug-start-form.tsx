"use client";

import type { TugAdmin } from "@hype/contracts/tug-of-war";
import { TUG_LIMITS } from "@hype/contracts/tug-of-war-rules";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { type FormEvent, useId, useState } from "react";
import { EmptyState, Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { DateField } from "@/components/core/date-field";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { countLabel, formatNumberFull } from "@/lib/format";
import { zonePlace } from "@/lib/zone";

import { useStartTug } from "./use-tug-admin";

const { name: NAME, pullXp: PULL, rewardDays: DAYS } = TUG_LIMITS;

/** Starts an event now. The server checks the end and the pack again. */
export function TugStartForm({ packs }: { packs: TugAdmin["packs"] }) {
	const id = useId();
	const start = useStartTug();
	const [name, setName] = useState("Black vs White");
	const [pullXp, setPullXp] = useState("5000");
	const [days, setDays] = useState("7");
	const [packId, setPackId] = useState("");
	const [asks, setAsks] = useState(false);
	const ends = useZonedInput();
	const pack = packs.find((p) => p.id === packId);

	if (packs.length === 0) {
		return (
			<EmptyState
				hint="Make a campaign contract on the Campaigns page and leave it switched off. Its contracts are the reward of the winning side."
				title="There is no campaign contract for the winners yet"
			/>
		);
	}

	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (pack && ends.iso) {
			setAsks(true);
		}
	};
	return (
		<Panel>
			<PanelTitle
				hint="It starts at once, on every server and on the site."
				title="Start an event"
			/>
			<form className="mt-4 grid gap-4 md:grid-cols-2" onSubmit={submit}>
				<Field>
					<FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
					<Input
						id={`${id}-name`}
						maxLength={NAME.max}
						minLength={NAME.min}
						onChange={(e) => setName(e.target.value)}
						required
						value={name}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor={`${id}-ends`}>
						Ends ({zonePlace(ends.zone)})
					</FieldLabel>
					<DateField
						id={`${id}-ends`}
						kind="datetime"
						onChange={ends.onChange}
						required
						value={ends.value}
					/>
					<FieldDescription>
						Between {TUG_LIMITS.eventMinutes} minutes and {TUG_LIMITS.eventDays}{" "}
						days from now.
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor={`${id}-pull`}>Lead that wins at once</FieldLabel>
					<Input
						id={`${id}-pull`}
						inputMode="numeric"
						max={PULL.max}
						min={PULL.min}
						onChange={(e) => setPullXp(e.target.value)}
						required
						type="number"
						value={pullXp}
					/>
					<FieldDescription>
						In XP per active player, from {formatNumberFull(PULL.min)} to{" "}
						{formatNumberFull(PULL.max)}.
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor={`${id}-days`}>Days for the reward</FieldLabel>
					<Input
						id={`${id}-days`}
						inputMode="numeric"
						max={DAYS.max}
						min={DAYS.min}
						onChange={(e) => setDays(e.target.value)}
						required
						type="number"
						value={days}
					/>
					<FieldDescription>
						How long the winners can play their contract, up to {DAYS.max} days.
					</FieldDescription>
				</Field>
				<Field className="md:col-span-2">
					<FieldLabel htmlFor={`${id}-pack`}>
						Campaign contract of the winning side
					</FieldLabel>
					<OptionSelect
						id={`${id}-pack`}
						onValueChange={setPackId}
						options={packs.map((p) => ({
							label: p.name,
							note: countLabel(p.contracts, "contract"),
							value: p.id,
						}))}
						placeholder="Pick a campaign contract"
						required
						value={packId}
					/>
					<FieldDescription>
						Only campaign contracts that are switched off or behind a code, and
						that nobody has yet, are here.
						{pack?.hasCode ? " The code of this one stops working." : null}
					</FieldDescription>
				</Field>
				<Button
					busy={start.isPending}
					className="w-fit"
					disabled={!(pack && ends.iso)}
					type="submit"
				>
					Start the event
				</Button>
			</form>
			<ConfirmDialog
				confirmLabel="Start now"
				description={`Players can pick a side at once and the game chat tells everyone. The winners get "${pack?.name ?? ""}".`}
				onConfirm={() =>
					start.mutate({
						endsAt: ends.iso ?? "",
						name: name.trim(),
						pullXp: Number(pullXp),
						rewardDays: Number(days),
						rewardSetId: packId,
					})
				}
				onOpenChange={setAsks}
				open={asks}
				title={`Start ${name.trim()}?`}
			/>
		</Panel>
	);
}
