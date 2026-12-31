"use client";

import type {
	SupplyDropAdmin,
	SupplyDropQuality,
	SupplyDropSettings,
	SupplyDropSettingsSave,
} from "@hype/contracts/supply-drop";
import { Button } from "@hype/ui/components/button";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useSavedForm } from "@/hooks/use-saved-form";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";

import {
	type RarityDraft,
	readSettings,
	settingsDraftOf,
} from "./settings-draft";
import {
	type FieldWiring,
	NumField,
	RARITY_DELIVERY_FIELDS,
	RARITY_SALE_FIELDS,
	RarityGrid,
	ShelfSwitch,
} from "./settings-fields";
import { ROTATION_API, useRotationWrite } from "./use-rotation";

/** Field ids start with this: the console search lands on them (#1126). */
const ID = "rotation";

type TopKey = "markupPercent" | "maxCount" | "minCount" | "perPlayerLimit";

/**
 * The daily drop's settings, checked with the contract schema before they are
 * sent. The page reads `settings` again every minute: what was typed stays
 * (#5850).
 */
export function SettingsForm({
	settings,
	onReset,
}: {
	settings: SupplyDropSettings;
	/** Start the form over from `settings` (drops the edits and errors). */
	onReset: () => void;
}) {
	const form = useFormErrors();
	const attempt = useAttemptKey();
	const { base, dirty, draft, refused, saved, setDraft } = useSavedForm(
		settings,
		settingsDraftOf
	);

	const save = useRotationWrite(
		(body: SupplyDropSettingsSave) =>
			api
				.put<SupplyDropAdmin>(`${ROTATION_API}/settings`, body, {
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
		() => "Daily rotation settings saved"
	);

	const id = (path: string) => `${ID}-${path.replaceAll(".", "-")}`;
	const wiring: FieldWiring = {
		clear: (path) => form.clear(id(path)),
		error: (path) => form.error(id(path)),
		id,
		invalid: (path) => form.invalid(id(path)),
	};
	const setTop = (key: TopKey, value: string) =>
		setDraft((d) => ({ ...d, [key]: value }));
	const setRarity = (
		quality: SupplyDropQuality,
		key: keyof RarityDraft,
		value: string
	) =>
		setDraft((d) => ({
			...d,
			rarities: {
				...d.rarities,
				[quality]: { ...d.rarities[quality], [key]: value },
			},
		}));

	const checks = () => {
		const read = readSettings(draft);
		return Object.fromEntries(
			Object.entries(read.errors ?? {}).map(([path, message]) => [
				id(path),
				message,
			])
		);
	};
	const submit = () => {
		const read = readSettings(draft);
		if (read.settings) {
			save.mutate(
				{ ...read.settings, seen: base },
				{
					onError: refused,
					onSuccess: (view) => saved(draft, view.settings),
				}
			);
		}
	};
	const top = (key: TopKey, label: string, hint?: string) => (
		<NumField
			hint={hint}
			label={label}
			onChange={(value) => setTop(key, value)}
			path={key}
			value={draft[key]}
			wiring={wiring}
		/>
	);

	return (
		<form
			className="space-y-4 rounded-xl bg-card p-4"
			noValidate
			onSubmit={form.onSubmit(submit, checks)}
		>
			<div>
				<h3 className="font-semibold text-base">Settings</h3>
				<p className="text-muted-foreground text-sm">
					Changes apply from the next rotation. Turning the drop off leaves
					today's offers on sale; turning it on fills it at once when today has
					no rotation yet.
				</p>
			</div>
			<fieldset className="space-y-4">
				<legend className="mb-2 font-medium text-sm">Daily drop</legend>
				<ShelfSwitch
					checked={draft.enabled}
					id={id("enabled")}
					label="Rare items the shop does not sell, from the pool"
					onChange={(checked) => setDraft((d) => ({ ...d, enabled: checked }))}
				/>
				<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
					{top("minCount", "Fewest items")}
					{top("maxCount", "Most items")}
					{top(
						"markupPercent",
						"Markup on the market price (%)",
						"100 = the 30-day Market median, used for items sold 3 or more times."
					)}
					{top("perPlayerLimit", "Per player")}
				</div>
				<div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
					<RarityGrid
						fields={RARITY_SALE_FIELDS}
						hint="Floor: the lowest price, and the price of an item without enough Market sales. Units: stock of one pick. Weight: the chance of being picked against the other rarities (0 = never)."
						onChange={setRarity}
						rarities={draft.rarities}
						title="Per rarity"
						wiring={wiring}
					/>
					<RarityGrid
						fields={RARITY_DELIVERY_FIELDS}
						hint="Days: 1 to 7 to arrive. Gem floor: the rarity sells for gems, at the credit price turned into gems (rounded up), never below this floor. Blank: it sells for credits."
						onChange={setRarity}
						rarities={draft.rarities}
						title="Delivery and gems per rarity"
						wiring={wiring}
					/>
				</div>
			</fieldset>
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
