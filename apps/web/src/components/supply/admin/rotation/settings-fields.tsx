"use client";

import {
	SUPPLY_DROP_QUALITIES,
	type SupplyDropQuality,
} from "@hype/contracts/supply-drop";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import type { ReactNode } from "react";
import { type Currency, CurrencyIcon } from "@/components/core/currency-icon";
import { QualityDot } from "@/components/items/item-image";

import type { RarityDraft } from "./settings-draft";

/** Form wiring of one field, by its path in the settings. */
export interface FieldWiring {
	clear: (path: string) => void;
	error: (path: string) => ReactNode;
	id: (path: string) => string;
	invalid: (path: string) => {
		"aria-describedby"?: string;
		"aria-invalid"?: true;
	};
}

/** A typed number (whole, or credits with `money`), its label and hint. */
export function NumField({
	path,
	label,
	hint,
	money = false,
	value,
	onChange,
	wiring,
}: {
	path: string;
	label: string;
	hint?: string;
	money?: boolean;
	value: string;
	onChange: (value: string) => void;
	wiring: FieldWiring;
}) {
	const id = wiring.id(path);
	return (
		<div className="space-y-1">
			<Label htmlFor={id}>{label}</Label>
			<Input
				autoComplete="off"
				className="tabular-nums"
				id={id}
				inputMode={money ? "decimal" : "numeric"}
				onChange={(e) => {
					onChange(e.target.value);
					wiring.clear(path);
				}}
				value={value}
				{...wiring.invalid(path)}
			/>
			{wiring.error(path) ??
				(hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null)}
		</div>
	);
}

/** On/off switch of a shelf. */
export function ShelfSwitch({
	id,
	label,
	checked,
	onChange,
}: {
	id: string;
	label: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
}) {
	return (
		<div className="flex items-center gap-2">
			<Switch checked={checked} id={id} onCheckedChange={onChange} />
			<Label htmlFor={id}>{label}</Label>
		</div>
	);
}

/** One column of a rarity grid. */
interface RarityField {
	/** Its icon stands before the heading. */
	currency?: Currency;
	/** Column heading. */
	head: string;
	key: keyof RarityDraft;
	/** Name read out with the rarity ("Rare units"). */
	label: string;
	money: boolean;
}

/** Price and stock of a drop pick. */
export const RARITY_SALE_FIELDS: RarityField[] = [
	{
		currency: "credits",
		head: "Floor ($)",
		key: "floorPrice",
		label: "floor price (credits)",
		money: true,
	},
	{ head: "Units", key: "stock", label: "units", money: false },
	{ head: "Weight", key: "weight", label: "weight", money: false },
];

/** Delivery time and currency of a drop pick. */
export const RARITY_DELIVERY_FIELDS: RarityField[] = [
	{ head: "Days", key: "deliveryDays", label: "delivery days", money: false },
	{
		currency: "gems",
		head: "Gem floor",
		key: "gemFloor",
		label: "gem floor",
		money: false,
	},
];

/**
 * Static grid classes (Tailwind reads them whole), by number of fields. On a
 * phone the first of three, the price, is wider: "4999.99" has to fit.
 */
const COLUMNS: Record<number, string> = {
	2: "grid grid-cols-[6.5rem_repeat(2,minmax(0,1fr))] gap-2",
	3: "grid grid-cols-[6.5rem_repeat(3,minmax(0,1fr))] gap-2 max-md:grid-cols-[5.5rem_minmax(0,1.6fr)_repeat(2,minmax(0,1fr))]",
};

/** `fields` of every rarity, one row each. */
export function RarityGrid({
	title,
	hint,
	fields,
	rarities,
	onChange,
	wiring,
}: {
	title: string;
	hint: string;
	fields: RarityField[];
	rarities: Record<SupplyDropQuality, RarityDraft>;
	onChange: (
		quality: SupplyDropQuality,
		key: keyof RarityDraft,
		value: string
	) => void;
	wiring: FieldWiring;
}) {
	const columns = COLUMNS[fields.length] ?? COLUMNS[3];
	return (
		<div className="space-y-2">
			<div>
				<p className="font-medium text-sm">{title}</p>
				<p className="text-muted-foreground text-xs">{hint}</p>
			</div>
			<div aria-hidden className={`${columns} text-muted-foreground text-xs`}>
				<span>Rarity</span>
				{fields.map((field) => (
					<span className="flex items-center gap-1" key={field.key}>
						{field.currency ? (
							<CurrencyIcon className="size-3.5" currency={field.currency} />
						) : null}
						{field.head}
					</span>
				))}
			</div>
			{SUPPLY_DROP_QUALITIES.map((quality) => (
				<div className={`${columns} items-center`} key={quality}>
					<span className="flex items-center gap-1.5 truncate text-sm">
						<QualityDot quality={quality} />
						{quality}
					</span>
					{fields.map((field) => {
						const path = `rarities.${quality}.${field.key}`;
						const id = wiring.id(path);
						return (
							<div key={field.key}>
								<Label className="sr-only" htmlFor={id}>
									{quality} {field.label}
								</Label>
								<Input
									autoComplete="off"
									className="tabular-nums"
									id={id}
									inputMode={field.money ? "decimal" : "numeric"}
									onChange={(e) => {
										onChange(quality, field.key, e.target.value);
										wiring.clear(path);
									}}
									value={rarities[quality][field.key]}
									{...wiring.invalid(path)}
								/>
							</div>
						);
					})}
					{fields.map((field) => (
						<div
							className="col-span-full empty:hidden"
							key={`${field.key}-error`}
						>
							{wiring.error(`rarities.${quality}.${field.key}`)}
						</div>
					))}
				</div>
			))}
		</div>
	);
}
