"use client";

import {
	canEditStaffItemField,
	STAFF_ITEM_LEVEL_MAX,
	STAFF_ITEM_PRICE_MAX,
	staffItemSalePrice,
} from "@hype/contracts/staff-item-registry";
import { Input } from "@hype/ui/components/input";

import { SimpleSelect } from "@/components/admin/simple-select";
import type { GroupProps } from "./editor-groups";
import {
	EditorField,
	EditorGroup,
	FlagRow,
	fieldId,
	NumberBox,
} from "./editor-inputs";
import { isGemPriced, percentLabel, priceLabel } from "./items-format";

const NO_SLOT = "0";

/** Slot and levels. Only the slots that take the item's type are offered. */
export function SlotGroup({ form, isRoot, meta }: GroupProps) {
	const { values } = form;
	const locked = !canEditStaffItemField("loadoutSlot", isRoot);
	const fitting = new Set(meta?.typeSlots[values.type] ?? []);
	const slotOptions = [
		{ label: "None", value: NO_SLOT },
		...(meta?.slots ?? [])
			.filter(
				(slot) => fitting.has(slot.slot) || slot.slot === values.loadoutSlot
			)
			.map((slot) => ({
				label: `${slot.label} (slot ${slot.slot})`,
				value: String(slot.slot),
			})),
	];
	return (
		<EditorGroup group="slot">
			<EditorField
				field="loadoutSlot"
				help={
					fitting.size === 0
						? `Items of type ${values.type} are not equipped, so there is no slot to pick.`
						: undefined
				}
				locked={locked}
				wide
			>
				{locked ? (
					<Input
						className="max-w-sm"
						disabled
						id={fieldId("loadoutSlot")}
						readOnly
						value={
							slotOptions.find(
								(option) => option.value === String(values.loadoutSlot)
							)?.label ?? `Slot ${values.loadoutSlot}`
						}
					/>
				) : (
					<SimpleSelect
						className="max-w-sm"
						id={fieldId("loadoutSlot")}
						onChange={(next) => form.set("loadoutSlot", Number(next))}
						options={slotOptions}
						value={String(values.loadoutSlot)}
					/>
				)}
			</EditorField>
			<EditorField field="minLevel" locked={locked}>
				<NumberBox
					disabled={locked}
					id={fieldId("minLevel")}
					max={STAFF_ITEM_LEVEL_MAX}
					onChange={(next) => form.set("minLevel", next)}
					value={values.minLevel}
				/>
			</EditorField>
			<EditorField field="maxLevel" locked={locked}>
				<NumberBox
					disabled={locked}
					id={fieldId("maxLevel")}
					max={STAFF_ITEM_LEVEL_MAX}
					onChange={(next) => form.set("maxLevel", next)}
					value={values.maxLevel}
				/>
			</EditorField>
		</EditorGroup>
	);
}

/** Shop: price, sale with the price players pay, featured. */
export function ShopGroup({ form, isRoot }: GroupProps) {
	const { values } = form;
	const locked = !canEditStaffItemField("price", isRoot);
	const gems = isGemPriced(values.function);
	const pays = staffItemSalePrice(values.price, values.sale);
	return (
		<EditorGroup group="shop">
			<EditorField
				field="price"
				help={
					gems
						? "In gems: EXP packs and Titan Plus gifts are sold for gems. 0 keeps the item out of the shop."
						: undefined
				}
				locked={locked}
			>
				<NumberBox
					decimals={gems ? 0 : 2}
					disabled={locked}
					id={fieldId("price")}
					max={STAFF_ITEM_PRICE_MAX}
					onChange={(next) => form.set("price", next)}
					scale={gems ? 1 : 100}
					suffix={gems ? "gems" : "credits, in dollars"}
					value={values.price}
				/>
			</EditorField>
			<EditorField field="sale" locked={locked}>
				<NumberBox
					decimals={2}
					disabled={locked}
					id={fieldId("sale")}
					max={1}
					onChange={(next) => form.set("sale", next)}
					scale={0.01}
					suffix="percent off"
					value={values.sale}
				/>
			</EditorField>
			<p
				aria-live="polite"
				className="bg-tint rounded-lg p-3 text-sm sm:col-span-2"
				role="status"
			>
				{values.price <= 0 ? (
					"Price 0: the item is not in the shop and not in plain chests."
				) : (
					<>
						Players pay{" "}
						<span className="font-semibold tabular-nums">
							{priceLabel(pays, values.function)}
						</span>
						{values.sale > 0
							? `, ${percentLabel(values.sale)} off ${priceLabel(values.price, values.function)}.`
							: "."}
						{pays <= 0 ? " That is free: you will be asked to confirm." : ""}
					</>
				)}
			</p>
			<FlagRow
				checked={values.featured}
				field="featured"
				locked={!canEditStaffItemField("featured", isRoot)}
				onChange={(next) => form.set("featured", next)}
			/>
		</EditorGroup>
	);
}

/** Trading: what players may do with copies. */
export function TradingGroup({ form, isRoot }: GroupProps) {
	const { values } = form;
	const locked = !canEditStaffItemField("isTradable", isRoot);
	return (
		<EditorGroup group="trading">
			<FlagRow
				checked={values.isGiftable}
				field="isGiftable"
				locked={locked}
				onChange={(next) => form.set("isGiftable", next)}
			/>
			<FlagRow
				checked={values.isMarketable}
				field="isMarketable"
				locked={locked}
				onChange={(next) => form.set("isMarketable", next)}
			/>
			<FlagRow
				checked={values.isTradable}
				field="isTradable"
				locked={locked}
				onChange={(next) => form.set("isTradable", next)}
			/>
		</EditorGroup>
	);
}
