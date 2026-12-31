"use client";

import {
	CUSTOM_PAINT_KEY,
	DEFAULT_CUSTOM_SPEC,
	PAINT_CANS,
	parsePaintSpec,
} from "@hype/contracts/item-paint";
import {
	ITEM_FUNCTION_FORMATS,
	ITEM_KIND_BY_ID,
	type ItemFunctionParts,
	type ItemKindId,
} from "@hype/contracts/staff-item-kinds";
import type { StaffItemsMeta } from "@hype/contracts/staff-items";
import { ColorPicker } from "@hype/ui/components/color-picker";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";

import { CustomPaintEditor } from "@/components/paint/custom-paint-editor";

import { NumberBox } from "./editor-inputs";
import { LOOK_LISTS } from "./function-look-lists";
import { hexColor } from "./items-format";
import { TitleColourInput } from "./title-colour-input";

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
			<OptionSelect
				className="max-w-sm"
				id={id}
				onValueChange={(next) => onChange(next === NONE ? "" : next)}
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

/** In the paint list: the can holds a colour or gradient of its own. */
const OWN_PAINT = "own";

/** A Paint Can's paint: a known one, one of its own, or the owner's pick. */
function PaintInput({
	onChange,
	value,
}: {
	onChange: (value: string) => void;
	value: string;
}) {
	const own = parsePaintSpec(value);
	return (
		<>
			<ListInput
				help="A known paint, a colour or gradient of the can's own, or any colour the owner picks."
				id="item-fn-list"
				label="Paint"
				onChange={(next) =>
					onChange(next === OWN_PAINT ? DEFAULT_CUSTOM_SPEC : next)
				}
				options={[
					{ label: "Its own colour or gradient", value: OWN_PAINT },
					{ label: "Any colour, the owner picks", value: CUSTOM_PAINT_KEY },
					...PAINT_CANS.map((can) => ({ label: can.name, value: can.key })),
				]}
				value={own ? OWN_PAINT : value}
			/>
			{own ? (
				<div className="sm:col-span-2">
					<CustomPaintEditor onChange={onChange} value={own} />
				</div>
			) : null}
		</>
	);
}

/** The inputs of the chosen kind. They write `parts`; the server writes the string. */
export function KindInputs({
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
		case "paint":
			return (
				<PaintInput onChange={(next) => onParts({ name: next })} value={name} />
			);
		case "afkSprite":
		case "backbling":
		case "miniHat":
		case "petEgg":
		case "petFood":
		case "ragdoll":
			return (
				<ListInput
					help={LOOK_LISTS[def.input].help}
					id="item-fn-list"
					label={LOOK_LISTS[def.input].label}
					onChange={(next) => onParts({ name: next })}
					options={LOOK_LISTS[def.input].options}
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
