"use client";

import { DEATH_RAGDOLL_LOOKS } from "@hype/contracts/death-ragdolls";
import {
	ITEM_FUNCTION_FORMATS,
	ITEM_KIND_BY_ID,
	ITEM_KIND_GROUP_LABEL,
	ITEM_KIND_GROUPS,
	ITEM_KINDS,
	type ItemFunctionParts,
	type ItemKindId,
	itemSoundPath,
} from "@hype/contracts/staff-item-kinds";
import { STAFF_ITEM_FIELD_BY_KEY } from "@hype/contracts/staff-item-registry";
import type { StaffItemsMeta } from "@hype/contracts/staff-items";
import { Button } from "@hype/ui/components/button";
import { ColorPicker } from "@hype/ui/components/color-picker";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";

import { SimpleSelect } from "@/components/admin/simple-select";

import { fieldId, NumberBox } from "./editor-inputs";
import { hexColor } from "./items-format";
import { TitleColourInput } from "./title-colour-input";
import type { ItemForm } from "./use-item-form";

const NONE = "none";
/** The label of the colour input per kind; other colour kinds paint chat. */
const COLOR_LABELS: Partial<Record<ItemKindId, string>> = {
	nameTag: "Tag colour",
	title: "Title colour",
};

/** A colour as a swatch picker plus its 6 digit code. */
function ColorInput({
	id,
	label,
	value,
	onChange,
}: {
	id: string;
	label: string;
	value: string | undefined;
	onChange: (value: string) => void;
}) {
	const hex = hexColor(value);
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<div className="flex items-center gap-2">
				<ColorPicker
					className="size-9"
					label={label}
					onValueChange={(next) => onChange(next.slice(1).toUpperCase())}
					value={hex}
				/>
				<Input
					aria-invalid={value && !hex ? true : undefined}
					autoComplete="off"
					className="max-w-32 tabular-nums"
					id={id}
					maxLength={7}
					onChange={(e) =>
						onChange(e.target.value.replace("#", "").toUpperCase())
					}
					placeholder="E7B53B"
					spellCheck={false}
					value={value ?? ""}
				/>
			</div>
			<FieldDescription>Six letters and digits, like E7B53B.</FieldDescription>
		</Field>
	);
}

/** A file or sprite name the game looks up; letters, digits, _ and -. */
function NameInput({
	id,
	label,
	help,
	value,
	onChange,
	valid,
	placeholder,
}: {
	id: string;
	label: string;
	help: string;
	value: string;
	onChange: (value: string) => void;
	valid: boolean;
	placeholder: string;
}) {
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Input
				aria-invalid={value && !valid ? true : undefined}
				autoComplete="off"
				id={id}
				maxLength={120}
				onChange={(e) => onChange(e.target.value.trim())}
				placeholder={placeholder}
				spellCheck={false}
				value={value}
			/>
			<FieldDescription>{help}</FieldDescription>
		</Field>
	);
}

function ListInput({
	id,
	label,
	help,
	value,
	onChange,
	options,
}: {
	id: string;
	label: string;
	help: string;
	value: string;
	onChange: (value: string) => void;
	options: { label: string; value: string }[];
}) {
	const known = options.some((option) => option.value === value);
	return (
		<Field className="sm:col-span-2">
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<SimpleSelect
				className="max-w-sm"
				id={id}
				onChange={(next) => onChange(next === NONE ? "" : next)}
				options={[
					{ label: "Not set", value: NONE },
					...(value && !known ? [{ label: `${value} (unknown)`, value }] : []),
					...options,
				]}
				value={value || NONE}
			/>
			<FieldDescription>{help}</FieldDescription>
		</Field>
	);
}

/** The inputs of the chosen kind. They write `parts`; the server writes the string. */
function KindInputs({
	kind,
	parts,
	onParts,
	meta,
}: {
	kind: ItemKindId;
	parts: ItemFunctionParts;
	onParts: (parts: ItemFunctionParts) => void;
	meta: StaffItemsMeta | undefined;
}) {
	const def = ITEM_KIND_BY_ID[kind];
	const name = parts.name ?? "";
	const nameValid = (format: RegExp | null) =>
		!name || Boolean(format?.test(name));
	switch (def.input) {
		case "color": {
			const colour = (
				<ColorInput
					id="item-fn-color"
					label={COLOR_LABELS[kind] ?? "Chat colour"}
					onChange={(color) => onParts({ color })}
					value={parts.color}
				/>
			);
			return kind === "title" ? (
				<TitleColourInput
					onChange={(color) => onParts({ color })}
					solid={colour}
					value={parts.color}
				/>
			) : (
				colour
			);
		}
		case "twoColors":
			return (
				<>
					<ColorInput
						id="item-fn-red"
						label="Name colour on RED"
						onChange={(red) => onParts({ ...parts, red })}
						value={parts.red}
					/>
					<ColorInput
						id="item-fn-blu"
						label="Name colour on BLU"
						onChange={(blu) => onParts({ ...parts, blu })}
						value={parts.blu}
					/>
				</>
			);
		case "sound":
		case "soundSeconds":
			return (
				<>
					<NameInput
						help="The file name without .mp3. Letters, digits, _ and - only."
						id="item-fn-sound"
						label="Sound file name"
						onChange={(next) => onParts({ ...parts, name: next })}
						placeholder="1400"
						valid={nameValid(ITEM_FUNCTION_FORMATS.sound)}
						value={name}
					/>
					{def.input === "soundSeconds" ? (
						<Field>
							<FieldLabel htmlFor="item-fn-seconds">
								Length of one loop
							</FieldLabel>
							<NumberBox
								decimals={1}
								id="item-fn-seconds"
								max={9999}
								onChange={(seconds) => onParts({ ...parts, seconds })}
								suffix="seconds"
								value={parts.seconds ?? 0}
							/>
							<FieldDescription>
								The music starts again after this many seconds.
							</FieldDescription>
						</Field>
					) : null}
				</>
			);
		case "sprite":
			return (
				<NameInput
					help="The sprite name in materials/Titan2/Content/Items/emote, without .vmt."
					id="item-fn-sprite"
					label="Sprite name"
					onChange={(next) => onParts({ name: next })}
					placeholder="kappa"
					valid={nameValid(ITEM_FUNCTION_FORMATS.sprite)}
					value={name}
				/>
			);
		case "material":
			return (
				<NameInput
					help="The full material path, ending in .vmt."
					id="item-fn-material"
					label="Trail material"
					onChange={(next) => onParts({ name: next })}
					placeholder="materials/sprites/trails/rainbow.vmt"
					valid={nameValid(ITEM_FUNCTION_FORMATS.material)}
					value={name}
				/>
			);
		case "giftCard":
		case "expPack": {
			const gift = def.input === "giftCard";
			return (
				<Field>
					<FieldLabel htmlFor="item-fn-amount">
						{gift ? "Credits it adds" : "EXP it adds"}
					</FieldLabel>
					<NumberBox
						id="item-fn-amount"
						max={gift ? meta?.limits.giftMaxDollars : meta?.limits.expMax}
						onChange={(amount) => onParts({ amount })}
						suffix={gift ? "dollars of credits" : "EXP"}
						value={parts.amount ?? 0}
					/>
					<FieldDescription>
						{gift
							? "Added to the wallet of the player who uses the card."
							: "Added to the player who uses the pack."}
					</FieldDescription>
				</Field>
			);
		}
		case "consumable":
			return (
				<ListInput
					help="Only effects the game plugin knows. A new effect is added to the game first."
					id="item-fn-list"
					label="Effect"
					onChange={(next) => onParts({ name: next })}
					options={(meta?.consumables ?? []).map((value) => ({
						label: value.replace("Item_", ""),
						value,
					}))}
					value={name}
				/>
			);
		case "chest":
			return (
				<ListInput
					help="A plain chest drops a random item of its own quality. The others drop from a fixed seasonal pool."
					id="item-fn-list"
					label="Chest"
					onChange={(next) => onParts({ name: next })}
					options={(meta?.chests ?? []).map((value) => ({
						label:
							value === "Chest" ? "Plain chest" : value.replace("Chest_", ""),
						value,
					}))}
					value={name}
				/>
			);
		case "ragdoll":
			return (
				<ListInput
					help="Only looks the game plugin knows. Random shows another one for every body."
					id="item-fn-list"
					label="Look of the body"
					onChange={(next) => onParts({ name: next })}
					options={Object.entries(DEATH_RAGDOLL_LOOKS).map(
						([value, label]) => ({ label, value })
					)}
					value={name}
				/>
			);
		default:
			return (
				<ListInput
					help="Most items of this kind have no function. The special ones have a handler of their own on the site."
					id="item-fn-list"
					label="Special function"
					onChange={(next) => onParts({ name: next })}
					options={meta?.specials ?? []}
					value={name}
				/>
			);
	}
}

/**
 * "What it does": the kind picker first, then only that kind's inputs. The
 * function string is shown small underneath; the owner can edit it directly
 * behind "Edit raw function", and the server still refuses anything the
 * kind registry cannot read.
 */
export function FunctionPicker({
	form,
	meta,
	locked,
	isRoot,
}: {
	form: ItemForm;
	meta: StaffItemsMeta | undefined;
	locked: boolean;
	isRoot: boolean;
}) {
	const def = ITEM_KIND_BY_ID[form.kind];
	const path = itemSoundPath(form.kind, form.values.function);
	return (
		<>
			<fieldset className="space-y-3 sm:col-span-2" disabled={locked}>
				<legend className="font-medium text-sm">Kind</legend>
				{ITEM_KIND_GROUPS.map((group) => (
					<div className="flex flex-wrap items-center gap-1.5" key={group}>
						<span className="w-full text-muted-foreground text-xs sm:w-28">
							{ITEM_KIND_GROUP_LABEL[group]}
						</span>
						{ITEM_KINDS.filter((kind) => kind.group === group).map((kind) => (
							<button
								aria-pressed={form.kind === kind.id}
								className={cn(
									"h-8 rounded-full px-3 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
									form.kind === kind.id
										? "bg-foreground text-background"
										: "bg-tint text-muted-foreground hover:bg-tint-strong hover:text-foreground"
								)}
								key={kind.id}
								onClick={() => form.setKind(kind.id)}
								type="button"
							>
								{kind.label}
							</button>
						))}
					</div>
				))}
				<p className="text-muted-foreground text-sm">{def.hint}</p>
			</fieldset>
			{locked || form.raw ? null : (
				<KindInputs
					kind={form.kind}
					meta={meta}
					onParts={form.setParts}
					parts={form.parts}
				/>
			)}
			{form.raw ? (
				<Field className="sm:col-span-2">
					<FieldLabel htmlFor={fieldId("function")}>Raw function</FieldLabel>
					<Input
						autoComplete="off"
						id={fieldId("function")}
						maxLength={STAFF_ITEM_FIELD_BY_KEY.function.max}
						onChange={(e) => form.set("function", e.target.value.trim())}
						spellCheck={false}
						value={form.values.function}
					/>
					<FieldDescription>
						Saved only if it is a function the game or the site knows for this
						type. Anything else is refused.
					</FieldDescription>
				</Field>
			) : null}
			{path ? (
				<div className="rounded-lg bg-tint p-3 text-sm sm:col-span-2">
					<p className="font-medium">The game plays this file</p>
					<p className="mt-0.5 break-all tabular-nums">{path}</p>
					<p className="mt-1 text-muted-foreground">
						The file must be in the content pack. Nothing is uploaded from here.
					</p>
				</div>
			) : null}
			<div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs sm:col-span-2">
				<span className="min-w-0 break-all">
					Function:{" "}
					<span className="text-foreground tabular-nums">
						{form.values.function || "none"}
					</span>
				</span>
				{isRoot && !locked ? (
					<Button
						onClick={() => form.setRaw(!form.raw)}
						size="xs"
						type="button"
						variant="ghost"
					>
						{form.raw ? "Back to the kind picker" : "Edit raw function"}
					</Button>
				) : null}
			</div>
		</>
	);
}
