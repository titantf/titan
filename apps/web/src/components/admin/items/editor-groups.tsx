"use client";

import { canFail, FAIL_CHANCE_MAX } from "@hype/contracts/item-fail-chance";
import { itemTypeStaffName } from "@hype/contracts/item-type-names";
import { qualityColor } from "@hype/contracts/items";
import { ITEM_KIND_BY_ID } from "@hype/contracts/staff-item-kinds";
import {
	canEditStaffItemField,
	STAFF_ITEM_FIELD_BY_KEY,
} from "@hype/contracts/staff-item-registry";
import type { StaffItemsMeta } from "@hype/contracts/staff-items";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Textarea } from "@hype/ui/components/textarea";

import { EditorField, EditorGroup, fieldId, NumberBox } from "./editor-inputs";
import { FunctionPicker } from "./function-picker";
import { ImageField } from "./image-field";
import { TypeExplanation } from "./type-explanation";
import type { ItemForm } from "./use-item-form";

export interface GroupProps {
	form: ItemForm;
	isRoot: boolean;
	meta: StaffItemsMeta | undefined;
}

/** Select options; `name` is what a value reads as (an item type's name). */
const options = (
	values: readonly string[],
	current: string,
	name: (value: string) => string = (value) => value
) =>
	[...new Set([current, ...values])]
		.filter(Boolean)
		.map((value) => ({ label: name(value), value }));

/** Identity: name, type, quality, description. */
export function IdentityGroup({ form, isRoot, meta }: GroupProps) {
	const { values } = form;
	const typeLocked = !canEditStaffItemField("type", isRoot);
	const qualityLocked = !canEditStaffItemField("quality", isRoot);
	// The kind decides which types make sense; "Other" allows every type.
	const kindTypes = ITEM_KIND_BY_ID[form.kind].types;
	const types =
		form.kind === "other" || form.kind === "chest"
			? (meta?.types ?? [])
			: kindTypes;
	return (
		<EditorGroup group="identity">
			<EditorField field="name" wide>
				<Input
					autoComplete="off"
					id={fieldId("name")}
					maxLength={STAFF_ITEM_FIELD_BY_KEY.name.max}
					onChange={(e) => form.set("name", e.target.value)}
					placeholder="Name Tag: Esquire"
					required
					value={values.name}
				/>
			</EditorField>
			<EditorField field="type" locked={typeLocked}>
				{typeLocked ? (
					<Input
						disabled
						id={fieldId("type")}
						readOnly
						value={itemTypeStaffName(values.type)}
					/>
				) : (
					<OptionSelect
						id={fieldId("type")}
						onValueChange={(next) => form.set("type", next)}
						options={options(types, values.type, itemTypeStaffName)}
						value={values.type}
					/>
				)}
			</EditorField>
			<EditorField field="quality" locked={qualityLocked}>
				{qualityLocked ? (
					<Input
						disabled
						id={fieldId("quality")}
						readOnly
						value={values.quality}
					/>
				) : (
					<OptionSelect
						id={fieldId("quality")}
						onValueChange={(next) => form.set("quality", next)}
						options={options(meta?.qualities ?? [], values.quality).map(
							(option) => ({
								...option,
								mark: { color: qualityColor(option.value) },
							})
						)}
						value={values.quality}
					/>
				)}
			</EditorField>
			<EditorField field="typeCustom" wide>
				<Input
					autoComplete="off"
					id={fieldId("typeCustom")}
					maxLength={STAFF_ITEM_FIELD_BY_KEY.typeCustom.max}
					onChange={(e) => form.set("typeCustom", e.target.value)}
					value={values.typeCustom}
				/>
			</EditorField>
			<TypeExplanation type={values.type} />
			<EditorField field="description" wide>
				<Textarea
					id={fieldId("description")}
					maxLength={STAFF_ITEM_FIELD_BY_KEY.description.max}
					onChange={(e) => form.set("description", e.target.value)}
					rows={4}
					value={values.description}
				/>
			</EditorField>
		</EditorGroup>
	);
}

/** Looks: the picture, behind the one image component. */
export function LooksGroup({ form }: GroupProps) {
	return (
		<EditorGroup group="looks">
			<EditorField field="image" wide>
				<ImageField
					id={fieldId("image")}
					maxLength={STAFF_ITEM_FIELD_BY_KEY.image.max}
					onChange={(next) => form.set("image", next)}
					value={form.values.image}
				/>
			</EditorField>
		</EditorGroup>
	);
}

/** What it does: the kind picker and the kind's inputs. */
export function FunctionGroup({ form, isRoot, meta }: GroupProps) {
	const { values } = form;
	const failLocked = !canEditStaffItemField("failChance", isRoot);
	return (
		<EditorGroup group="function">
			<FunctionPicker
				form={form}
				isRoot={isRoot}
				locked={!canEditStaffItemField("function", isRoot)}
				meta={meta}
			/>
			{canFail(values) || values.failChance > 0 ? (
				<EditorField field="failChance" locked={failLocked}>
					<NumberBox
						disabled={failLocked}
						id={fieldId("failChance")}
						max={FAIL_CHANCE_MAX}
						onChange={(next) => form.set("failChance", next)}
						suffix="%"
						value={values.failChance}
					/>
				</EditorField>
			) : null}
		</EditorGroup>
	);
}
