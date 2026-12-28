"use client";

// Attributes of a robot or of one of its items (#1303, #1618): found with the
// search, each with the control its value needs and what the value does in
// words. A switch for on and off, a slider for a multiplier, a colour, a
// condition, steps for a plain number.

import { statLine } from "@hype/contracts/balance/stat-words";
import { attributeInfo } from "@hype/contracts/mvm/catalog/attributes";
import { namedStat } from "@hype/contracts/stats/named-stats";
import { Button } from "@hype/ui/components/button";
import { ColorPicker } from "@hype/ui/components/color-picker";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { StatLines } from "@/components/tf2/stat-lines";
import {
	type AttributeInput,
	attributeInput,
	attributeStart,
} from "@/lib/mvm/attribute-names";
import { colorNumber, hexColor } from "@/lib/mvm/colors";
import { type AttributeRow, newId } from "@/lib/mvm/mission";

import { TextField, ToggleField } from "./fields";
import { NumberField } from "./number-field";
import { AttributePicker } from "./options/attribute-picker";
import { ConditionField } from "./options/condition-field";
import { FieldLabel, type FieldLook } from "./options/field-label";
import { TOUCH_ICON, TOUCH_ROW } from "./touch";

const capital = (text: string) =>
	`${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** How a row names itself: in plain words, with the game's name under it. */
function rowLook(name: string): FieldLook {
	const info = attributeInfo(name);
	return info
		? {
				group: info.group,
				label: info.means,
				note: name,
				rafmod: info.rafmod,
			}
		: { group: "other", label: capital(name) };
}

/** What a value does, in TF2's words and colour. */
function Says({ name, value }: { name: string; value: string }) {
	return value.trim() === "" || Number.isNaN(Number(value)) ? null : (
		<StatLines
			className="px-2 py-1 text-xs"
			label="What it does"
			stats={[statLine({ name, value })]}
		/>
	);
}

interface ValueProps<K extends AttributeInput["kind"]> {
	input: Extract<AttributeInput, { kind: K }>;
	look: FieldLook;
	onChange: (value: string) => void;
	row: AttributeRow;
}

function NumberValue({
	input: { kind, max, min, start, step },
	look,
	onChange,
	row,
}: ValueProps<"number" | "times">) {
	const info = attributeInfo(row.name);
	return (
		<NumberField
			{...look}
			onChange={onChange}
			range={{ max: kind === "times" ? undefined : max, min, step }}
			says={
				info ? (value) => <Says name={row.name} value={value} /> : undefined
			}
			slider={max === undefined ? undefined : { max, min, step }}
			start={start}
			value={row.value}
		/>
	);
}

function ColorValue({ look, onChange, row }: ValueProps<"color">) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-2">
			<FieldLabel {...look} />
			<ColorPicker
				label={look.label}
				onValueChange={(hex) => onChange(colorNumber(hex))}
				value={hexColor(row.value)}
			/>
		</div>
	);
}

function ValueField({
	onChange,
	row,
}: {
	onChange: (value: string) => void;
	row: AttributeRow;
}) {
	const input = attributeInput(row.name);
	const look = rowLook(row.name);
	switch (input.kind) {
		case "color":
			return (
				<ColorValue input={input} look={look} onChange={onChange} row={row} />
			);
		case "cond":
			return (
				<ConditionField
					{...look}
					onPick={(info) => onChange(`${info.number}`)}
					value={row.value}
				/>
			);
		case "switch":
			return (
				<div className="grid gap-1.5">
					<ToggleField
						{...look}
						checked={row.value.trim() === input.on}
						onChange={(on) => onChange(on ? input.on : input.off)}
					/>
					{/* The label says what the ones TF2 has no words for do. */}
					{namedStat(row.name, row.value) ? (
						<Says name={row.name} value={row.value} />
					) : null}
				</div>
			);
		case "text":
			return <TextField {...look} onChange={onChange} value={row.value} />;
		default:
			return (
				<NumberValue input={input} look={look} onChange={onChange} row={row} />
			);
	}
}

/** Attribute names and values, as in CharacterAttributes. */
export function AttributeRows({
	onChange,
	rows,
	...look
}: FieldLook & {
	onChange: (rows: AttributeRow[]) => void;
	rows: readonly AttributeRow[];
}) {
	const [open, setOpen] = useState(false);
	return (
		<fieldset className="grid min-w-0 gap-2">
			<legend className="mb-2">
				<FieldLabel {...look} />
			</legend>
			{rows.length > 0 ? (
				<ul className="grid @xl:grid-cols-2 gap-1.5">
					{rows.map((row) => (
						<li
							className="flex min-w-0 items-start gap-2 rounded-lg bg-tint p-2.5"
							key={row.id}
						>
							<div className="min-w-0 flex-1">
								<ValueField
									onChange={(value) =>
										onChange(
											rows.map((other) =>
												other.id === row.id ? { ...other, value } : other
											)
										)
									}
									row={row}
								/>
							</div>
							<Button
								aria-label={`Remove ${row.name}`}
								className={TOUCH_ICON}
								onClick={() =>
									onChange(rows.filter((other) => other.id !== row.id))
								}
								size="icon-sm"
								variant="ghost"
							>
								<XIcon />
							</Button>
						</li>
					))}
				</ul>
			) : null}
			<Button
				className={cn("justify-self-start", TOUCH_ROW)}
				onClick={() => setOpen(true)}
				size="sm"
				variant="outline"
			>
				<PlusIcon data-icon="inline-start" />
				Add attribute
			</Button>
			<AttributePicker
				names={rows.map((row) => row.name)}
				onOpenChange={setOpen}
				onPick={(name) =>
					onChange([
						...rows,
						{ id: newId(), name: name.trim(), value: attributeStart(name) },
					])
				}
				open={open}
			/>
		</fieldset>
	);
}
