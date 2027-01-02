"use client";

import {
	AD_CURRENCIES,
	AD_FIGURE_LIMITS,
	AD_FIGURE_SOURCES,
	AD_PLACES,
	type AdFigure,
	type AdFigureInput,
	type AdPlace,
	adPlaceFits,
} from "@hype/contracts/ad-earnings";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useId, useState } from "react";

import { DateField } from "@/components/core/date-field";
import { type FormErrors, useFormErrors } from "@/hooks/use-form-errors";
import { formatUtcDate } from "@/lib/utc";

import { useServerChoices } from "../people/use-server-choices";
import { SimpleSelect } from "../simple-select";
import {
	type FigureDraft,
	figureDraftOf,
	figureErrors,
	figureInputOf,
	withSource,
} from "./draft";
import { SOURCE_LABELS } from "./totals";

const PLACE_LABELS: Record<AdPlace, string> = {
	game: "All game servers",
	launcher: "Launcher",
	web: "Website",
};

const SOURCES = AD_FIGURE_SOURCES.map((value) => ({
	label: SOURCE_LABELS[value],
	value,
}));

const CURRENCIES = AD_CURRENCIES.map((value) => ({ label: value, value }));

/** The box a mistake belongs to, by field of the draft. */
type Ids = Record<
	"day" | "money" | "opened" | "payer" | "requests" | "shown",
	string
>;

interface PartProps {
	draft: FigureDraft;
	form: FormErrors;
	ids: Ids;
	set: (patch: Partial<FigureDraft>) => void;
}

function NumberField({
	draft,
	field,
	form,
	hint,
	ids,
	label,
	set,
}: PartProps & {
	field: "money" | "opened" | "requests" | "shown";
	hint?: string;
	label: string;
}) {
	const id = ids[field];
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Input
				autoComplete="off"
				id={id}
				inputMode={field === "money" ? "decimal" : "numeric"}
				maxLength={16}
				onChange={(e) => {
					set({ ...draft, [field]: e.target.value });
					form.clear(id);
				}}
				value={draft[field]}
				{...form.invalid(id)}
			/>
			{form.error(id) ??
				(hint ? <FieldDescription>{hint}</FieldDescription> : null)}
		</Field>
	);
}

/** Which figure it is: the day, source, place and who pays. */
function WhichFigure({ draft, form, ids, set }: PartProps) {
	const id = useId();
	const servers = useServerChoices();
	const places = [
		...AD_PLACES.map((value) => ({
			label: PLACE_LABELS[value],
			value: value as string,
		})),
		...(servers.data?.servers ?? []).map((server) => ({
			label: `#${server.label} ${server.name}`,
			value: server.id,
		})),
	].filter(({ value }) => adPlaceFits(draft.source, value));
	return (
		<div className="grid gap-4 sm:grid-cols-2">
			<Field>
				<FieldLabel htmlFor={`${id}-source`}>Source</FieldLabel>
				<SimpleSelect
					className="w-full"
					id={`${id}-source`}
					onChange={(source) => set(withSource(draft, source))}
					options={SOURCES}
					value={draft.source}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-place`}>Place</FieldLabel>
				<SimpleSelect
					className="w-full"
					id={`${id}-place`}
					onChange={(place) => set({ place })}
					options={places}
					value={draft.place}
				/>
				{servers.error ? (
					<FieldDescription>
						The list of game servers could not be loaded.
					</FieldDescription>
				) : null}
			</Field>
			<Field>
				<FieldLabel htmlFor={ids.payer}>Network or sponsor</FieldLabel>
				<Input
					autoComplete="off"
					id={ids.payer}
					maxLength={AD_FIGURE_LIMITS.payer}
					onChange={(e) => {
						set({ payer: e.target.value });
						form.clear(ids.payer);
					}}
					value={draft.payer}
					{...form.invalid(ids.payer)}
				/>
				{form.error(ids.payer)}
			</Field>
			<Field>
				<FieldLabel htmlFor={ids.day}>Day (UTC)</FieldLabel>
				<DateField
					id={ids.day}
					kind="date"
					onChange={(typed) => {
						set({ day: typed });
						form.clear(ids.day);
					}}
					value={draft.day}
					{...form.invalid(ids.day)}
				/>
				{form.error(ids.day)}
			</Field>
		</div>
	);
}

/**
 * Write down one day of a network's or sponsor's report, or change `figure`
 * (/admin/commerce/ad-earnings, titantf/titan#953). A dialog on a computer, a
 * drawer on a phone. Mount it when it opens: the fields start from `figure`
 * once.
 */
export function AdFigureForm({
	busy,
	figure,
	onClose,
	onSave,
	placeName,
}: {
	busy: boolean;
	figure?: AdFigure;
	onClose: () => void;
	onSave: (input: AdFigureInput) => void;
	placeName: (place: string) => string;
}) {
	const id = useId();
	const ids: Ids = {
		day: `${id}-day`,
		money: `${id}-money`,
		opened: `${id}-opened`,
		payer: `${id}-payer`,
		requests: `${id}-requests`,
		shown: `${id}-shown`,
	};
	const [draft, setDraft] = useState(() => figureDraftOf(figure));
	const form = useFormErrors();
	const send = () => {
		const input = figureInputOf(draft);
		if (input) {
			onSave(input);
		}
	};
	const checks = () => {
		const errors = figureErrors(draft);
		return {
			[ids.day]: errors.day,
			[ids.money]: errors.money,
			[ids.opened]: errors.opened,
			[ids.payer]: errors.payer,
			[ids.requests]: errors.requests,
			[ids.shown]: errors.shown,
		};
	};
	const part: PartProps = {
		draft,
		form,
		ids,
		set: (patch) => setDraft((d) => ({ ...d, ...patch })),
	};
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent className="sm:max-w-2xl">
				<form
					className="grid gap-4"
					noValidate
					onSubmit={form.onSubmit(send, checks)}
				>
					<DialogHeader>
						<DialogTitle>
							{figure ? `Edit ${figure.payer}` : "Add a figure"}
						</DialogTitle>
						<DialogDescription>
							{figure
								? `${SOURCE_LABELS[figure.source]}, ${placeName(figure.place)}, ${formatUtcDate(figure.day)}.`
								: "One day from a network's or sponsor's report. The same day, source, place and name again replaces the earlier figure."}{" "}
							Leave a box empty when the report does not say it.
						</DialogDescription>
					</DialogHeader>
					{figure ? null : <WhichFigure {...part} />}
					<div className="grid gap-4 sm:grid-cols-2">
						<NumberField
							{...part}
							field="money"
							hint={
								draft.source === "slot"
									? "What we get, after the network's share."
									: undefined
							}
							label="Earned"
						/>
						<Field>
							<FieldLabel htmlFor={`${id}-currency`}>Currency</FieldLabel>
							<SimpleSelect
								className="w-full"
								id={`${id}-currency`}
								onChange={(currency) => part.set({ currency })}
								options={CURRENCIES}
								value={draft.currency}
							/>
						</Field>
						{draft.source === "slot" ? (
							<>
								<NumberField
									{...part}
									field="requests"
									hint="How often the network was asked for an ad, also when it had none."
									label="Times asked for"
								/>
								<NumberField {...part} field="shown" label="Times shown" />
								<NumberField {...part} field="opened" label="Times opened" />
							</>
						) : null}
					</div>
					{draft.source === "slot" ? null : (
						<p className="text-muted-foreground text-sm">
							The site counts how often a sponsor line was shown, so only the
							money is typed in.
						</p>
					)}
					<DialogFooter>
						<Button onClick={onClose} type="button" variant="outline">
							Cancel
						</Button>
						<Button busy={busy} type="submit">
							{busy ? "Saving…" : "Save"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
