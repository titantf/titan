"use client";

import {
	DAILY_SALE_LIMITS,
	type DailySaleSettings,
	type DailySaleSettingsSave,
	type DailySalesAdmin,
	dailySaleSettingsSchema,
} from "@hype/contracts/daily-sales";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import { useId } from "react";

import {
	type FieldWiring,
	NumField,
	ShelfSwitch,
} from "@/components/supply/admin/rotation/settings-fields";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useSavedForm } from "@/hooks/use-saved-form";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";

import { DEALS_API, useDealsWrite } from "./use-daily-deals";

const { count, percent } = DAILY_SALE_LIMITS;
const WHOLE = /^\d{1,3}$/;

/** The settings as typed. */
const draftOf = (settings: DailySaleSettings) => ({
	...settings,
	count: String(settings.count),
});

/** 5% to 40% off, in the steps the server takes. */
const PERCENTS = Array.from(
	{ length: (percent.max - percent.min) / percent.step + 1 },
	(_, i) => {
		const value = percent.min + i * percent.step;
		return { label: `${value}% off`, value: String(value) };
	}
);

/** The names in `list` with `name` in or out. */
const toggled = <T extends string>(list: readonly T[], name: T, on: boolean) =>
	on ? [...list, name] : list.filter((other) => other !== name);

/** Tick boxes of what is left out of the deals. */
function LeftOut<T extends string>({
	title,
	hint,
	names,
	labelOf,
	value,
	onChange,
}: {
	title: string;
	hint: string;
	names: readonly T[];
	labelOf: (name: T) => string;
	value: readonly T[];
	onChange: (next: T[]) => void;
}) {
	const base = useId();
	return (
		<fieldset className="space-y-2">
			<legend className="font-medium text-sm">{title}</legend>
			<p className="text-muted-foreground text-xs">{hint}</p>
			<div className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-3 lg:grid-cols-4">
				{names.map((name, index) => (
					<div className="flex items-center gap-2" key={name}>
						<Checkbox
							checked={value.includes(name)}
							id={`${base}-${index}`}
							onCheckedChange={(on) => onChange(toggled(value, name, on))}
						/>
						<Label className="font-normal" htmlFor={`${base}-${index}`}>
							{labelOf(name)}
						</Label>
					</div>
				))}
			</div>
		</fieldset>
	);
}

/** One end of the discount range. */
function PercentField({
	label,
	path,
	value,
	onChange,
	wiring,
}: {
	label: string;
	path: string;
	value: number;
	onChange: (value: number) => void;
	wiring: FieldWiring;
}) {
	const id = wiring.id(path);
	return (
		<div className="space-y-1">
			<Label htmlFor={id}>{label}</Label>
			<OptionSelect
				id={id}
				onValueChange={(next) => {
					onChange(Number(next));
					wiring.clear(path);
				}}
				options={PERCENTS}
				value={String(value)}
				{...wiring.invalid(path)}
			/>
			{wiring.error(path)}
		</div>
	);
}

/**
 * How many deals a day, how big and which items never are one. The page reads
 * `settings` again every minute: what was typed stays (#5850).
 */
export function DealsSettings({
	settings,
	categories,
	onReset,
}: {
	settings: DailySaleSettings;
	/** Shop categories that can be left out. */
	categories: readonly string[];
	/** Start the form over from `settings` (drops the edits and errors). */
	onReset: () => void;
}) {
	const base = useId();
	const form = useFormErrors();
	const attempt = useAttemptKey();
	const {
		base: opened,
		dirty,
		draft,
		...edit
	} = useSavedForm(settings, draftOf);
	const change = (patch: Partial<typeof draft>) =>
		edit.setDraft((d) => ({ ...d, ...patch }));
	const next: DailySaleSettings = { ...draft, count: Number(draft.count) };

	const save = useDealsWrite(
		(body: DailySaleSettingsSave) =>
			api
				.put<DailySalesAdmin>(`${DEALS_API}/settings`, body, {
					idempotencyKey: attempt.keyFor(body),
				})
				.then(
					(view) => {
						attempt.reset();
						return view;
					},
					(error: unknown) => {
						attempt.settle(error);
						throw error;
					}
				),
		() => "Daily deals settings saved"
	);

	const id = (path: string) => `${base}-${path}`;
	const wiring: FieldWiring = {
		clear: (path) => form.clear(id(path)),
		error: (path) => form.error(id(path)),
		id,
		invalid: (path) => form.invalid(id(path)),
	};
	const amountOk =
		WHOLE.test(draft.count) &&
		next.count >= count.min &&
		next.count <= count.max;
	const checks = () => ({
		[id("count")]: amountOk
			? null
			: `Enter a whole number from ${count.min} to ${count.max}.`,
		[id("minPercent")]:
			next.minPercent > next.maxPercent
				? "The smallest discount cannot be larger than the largest."
				: null,
	});
	const submit = () => {
		const body = dailySaleSettingsSchema.safeParse(next);
		if (body.success) {
			save.mutate(
				{ ...body.data, seen: opened },
				{
					onError: edit.refused,
					onSuccess: (view) => edit.saved(draft, view.settings),
				}
			);
		}
	};

	return (
		<form
			className="space-y-4 rounded-xl bg-card p-4"
			noValidate
			onSubmit={form.onSubmit(submit, checks)}
		>
			<div>
				<h3 className="font-semibold text-base">Settings</h3>
				<p className="text-muted-foreground text-sm">
					Changes apply from the next set of deals. Turning the deals off ends
					today's discounts at once; turning them on picks today's at once.
				</p>
			</div>
			<ShelfSwitch
				checked={draft.enabled}
				id={id("enabled")}
				label="Pick new deals every day at 00:00 UTC"
				onChange={(enabled) => change({ enabled })}
			/>
			<div className="grid items-start gap-4 sm:grid-cols-3">
				<NumField
					hint={`From ${count.min} to ${count.max}.`}
					label="Deals a day"
					onChange={(typed) => change({ count: typed })}
					path="count"
					value={draft.count}
					wiring={wiring}
				/>
				<PercentField
					label="Smallest discount"
					onChange={(minPercent) => change({ minPercent })}
					path="minPercent"
					value={draft.minPercent}
					wiring={wiring}
				/>
				<PercentField
					label="Largest discount"
					onChange={(maxPercent) => {
						change({ maxPercent });
						wiring.clear("minPercent");
					}}
					path="maxPercent"
					value={draft.maxPercent}
					wiring={wiring}
				/>
			</div>
			<LeftOut
				hint="Ticked rarities are never picked on their own."
				labelOf={(quality) => quality}
				names={ITEM_QUALITIES}
				onChange={(excludedQualities) => change({ excludedQualities })}
				title="Leave out rarities"
				value={draft.excludedQualities}
			/>
			<LeftOut
				hint="Ticked categories are never picked on their own."
				labelOf={itemTypeName}
				names={categories}
				onChange={(excludedTypes) => change({ excludedTypes })}
				title="Leave out categories"
				value={draft.excludedTypes}
			/>
			{form.summary()}
			<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
				{dirty ? (
					<Button onClick={onReset} type="button" variant="outline">
						Undo changes
					</Button>
				) : null}
				<Button busy={save.isPending} type="submit">
					Save settings
				</Button>
			</div>
		</form>
	);
}
