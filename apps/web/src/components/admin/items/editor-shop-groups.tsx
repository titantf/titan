"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
import {
	OTHER_SHOP_CURRENCIES,
	type OtherShopCurrency,
	SHOP_CURRENCIES,
	SHOP_CURRENCY_LABELS,
	SHOP_CURRENCY_PRICE_MAX,
	type ShopCurrency,
} from "@hype/contracts/shop-currency";
import {
	canEditStaffItemField,
	STAFF_ITEM_LEVEL_MAX,
	STAFF_ITEM_LIMIT_MAX,
	STAFF_ITEM_PRICE_MAX,
	staffItemSalePrice,
} from "@hype/contracts/staff-item-registry";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { CurrencyAmount } from "@/components/core/currency-amount";
import type { GroupProps } from "./editor-groups";
import {
	EditorField,
	EditorGroup,
	FlagRow,
	fieldId,
	NumberBox,
} from "./editor-inputs";
import { isGemPriced, percentLabel } from "./items-format";
import { SaleDateField } from "./sale-date-field";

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
						? `Items of type ${itemTypeName(values.type)} are not equipped, so there is no slot to pick.`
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
					<OptionSelect
						className="max-w-sm"
						id={fieldId("loadoutSlot")}
						onValueChange={(next) => form.set("loadoutSlot", Number(next))}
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

interface PriceProps {
	form: GroupProps["form"];
	locked: boolean;
}

const CURRENCY_OPTIONS = SHOP_CURRENCIES.map((value) => ({
	label: SHOP_CURRENCY_LABELS[value],
	value,
}));

/**
 * What players pay with (#233). EXP packs, Titan+ gifts and other items with
 * a shop of their own keep the price field they have.
 */
function CurrencyField({ form, locked }: PriceProps) {
	const { currency, function: fn } = form.values;
	const shown = SHOP_CURRENCIES.find((one) => one === currency) ?? "credits";
	if (isGemPriced(fn) && shown === "credits") {
		return null;
	}
	const pick = (next: ShopCurrency) => {
		form.set("currency", next);
		// The other price would stay behind unseen, and the save refuses both.
		if (next === "credits") {
			form.set("currencyPrice", 0);
		} else {
			form.set("price", 0);
			form.set("sale", 0);
		}
	};
	return (
		<EditorField field="currency" locked={locked} wide>
			{locked ? (
				<Input
					className="max-w-sm"
					disabled
					id={fieldId("currency")}
					readOnly
					value={SHOP_CURRENCY_LABELS[shown]}
				/>
			) : (
				<OptionSelect
					className="max-w-sm"
					id={fieldId("currency")}
					onValueChange={pick}
					options={CURRENCY_OPTIONS}
					value={shown}
				/>
			)}
		</EditorField>
	);
}

/** The price in gems: a full price, there is no sale on it. */
function OtherPriceField({
	currency,
	form,
	locked,
}: PriceProps & { currency: OtherShopCurrency }) {
	const { currencyPrice } = form.values;
	return (
		<>
			<EditorField field="currencyPrice" locked={locked} wide>
				<NumberBox
					disabled={locked}
					id={fieldId("currencyPrice")}
					max={SHOP_CURRENCY_PRICE_MAX}
					onChange={(next) => form.set("currencyPrice", next)}
					suffix={SHOP_CURRENCY_LABELS[currency].toLowerCase()}
					value={currencyPrice}
				/>
			</EditorField>
			<p
				aria-live="polite"
				className="rounded-lg bg-tint p-3 text-sm sm:col-span-2"
				role="status"
			>
				{currencyPrice > 0 ? (
					<>
						Players pay{" "}
						<span className="font-semibold tabular-nums">
							<CurrencyAmount amount={currencyPrice} currency={currency} />
						</span>
						. It is not in plain chests and players cannot sell it back.
					</>
				) : (
					"Price 0: the item is not in the shop and not in plain chests."
				)}
			</p>
		</>
	);
}

/** The price in credits, or in gems for EXP packs and Titan+ gifts, and its sale. */
function CreditsPriceFields({ form, locked }: PriceProps) {
	const { values } = form;
	const gems = isGemPriced(values.function);
	const pays = staffItemSalePrice(values.price, values.sale);
	return (
		<>
			<EditorField
				field="price"
				help={
					gems
						? "In gems: EXP packs and Titan+ gifts are sold for gems. 0 keeps the item out of the shop."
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
				className="rounded-lg bg-tint p-3 text-sm sm:col-span-2"
				role="status"
			>
				{values.price <= 0 ? (
					"Price 0: the item is not in the shop and not in plain chests."
				) : (
					<>
						Players pay{" "}
						<span className="font-semibold tabular-nums">
							<CurrencyAmount
								amount={pays}
								currency={gems ? "gems" : "credits"}
							/>
						</span>
						{values.sale > 0 ? (
							<>
								, {percentLabel(values.sale)} off{" "}
								<CurrencyAmount
									amount={values.price}
									currency={gems ? "gems" : "credits"}
								/>
								.
							</>
						) : (
							"."
						)}
						{pays <= 0 ? " That is free: you will be asked to confirm." : ""}
					</>
				)}
			</p>
		</>
	);
}

/** Shop: currency, price, sale with the price players pay, featured, who can buy it and for how long. */
export function ShopGroup({ form, isRoot }: GroupProps) {
	const { values } = form;
	const locked = !canEditStaffItemField("price", isRoot);
	const other = OTHER_SHOP_CURRENCIES.find((one) => one === values.currency);
	return (
		<EditorGroup group="shop">
			<CurrencyField form={form} locked={locked} />
			{other ? (
				<OtherPriceField currency={other} form={form} locked={locked} />
			) : (
				<CreditsPriceFields form={form} locked={locked} />
			)}
			<FlagRow
				checked={values.featured}
				field="featured"
				locked={!canEditStaffItemField("featured", isRoot)}
				onChange={(next) => form.set("featured", next)}
			/>
			<FlagRow
				checked={values.plusOnly}
				field="plusOnly"
				locked={!canEditStaffItemField("plusOnly", isRoot)}
				onChange={(next) => form.set("plusOnly", next)}
			/>
			<SaleDateField
				field="saleStartsAt"
				locked={!canEditStaffItemField("saleStartsAt", isRoot)}
				onChange={(next) => form.set("saleStartsAt", next)}
				value={values.saleStartsAt}
			/>
			<SaleDateField
				field="saleEndsAt"
				locked={!canEditStaffItemField("saleEndsAt", isRoot)}
				onChange={(next) => form.set("saleEndsAt", next)}
				value={values.saleEndsAt}
			/>
			<EditorField
				field="shopLimit"
				locked={!canEditStaffItemField("shopLimit", isRoot)}
			>
				<NumberBox
					disabled={!canEditStaffItemField("shopLimit", isRoot)}
					id={fieldId("shopLimit")}
					max={STAFF_ITEM_LIMIT_MAX}
					onChange={(next) => form.set("shopLimit", next)}
					suffix="copies"
					value={values.shopLimit}
				/>
			</EditorField>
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
