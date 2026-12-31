"use client";

// A list of names picked from chips (#1303): spawn points, template files.
// A name that is not among the chips can be typed once and stays as a chip.

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, PlusIcon, SearchIcon } from "lucide-react";
import { type KeyboardEvent, useState } from "react";

import { isSubmitEnter } from "@/lib/keys";
import type { NameKind } from "@/lib/mvm/names/own";

import { FieldLabel, type FieldLook } from "./options/field-label";
import { NamePicker } from "./options/name-field";
import { OptionButton } from "./options/option-button";
import type { ChipLook } from "./spawn-point-look";
import { TOUCH_ROW } from "./touch";

/** A button that opens a box for one name the lists do not have. */
export function TypedName({
	label,
	onAdd,
}: {
	/** What the button and the box are called: "Another spawn point". */
	label: string;
	onAdd: (name: string) => void;
}) {
	const [text, setText] = useState<string | null>(null);
	if (text === null) {
		return (
			<Button
				className={TOUCH_ROW}
				onClick={() => setText("")}
				size="sm"
				variant="ghost"
			>
				<PlusIcon data-icon="inline-start" />
				{label}
			</Button>
		);
	}
	const name = text.trim();
	const add = () => {
		if (name) {
			onAdd(name);
		}
		setText(null);
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (isSubmitEnter(event)) {
			event.preventDefault();
			add();
		} else if (event.key === "Escape") {
			event.stopPropagation();
			setText(null);
		}
	};
	return (
		<div className="flex w-full max-w-sm items-center gap-1.5">
			<Input
				aria-label={label}
				autoFocus
				className={cn("min-w-0 flex-1", TOUCH_ROW)}
				onChange={(event) => setText(event.target.value)}
				onKeyDown={onKeyDown}
				spellCheck={false}
				value={text}
			/>
			<Button className={TOUCH_ROW} onClick={add}>
				{name ? "Add" : "Close"}
			</Button>
		</div>
	);
}

/** A button that searches one of the lists of names; a new one can be typed. */
export function SearchedName({
	kind,
	label,
	onAdd,
	picked,
}: {
	kind: NameKind;
	label: string;
	onAdd: (name: string) => void;
	picked: readonly string[];
}) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button
				className={TOUCH_ROW}
				onClick={() => setOpen(true)}
				size="sm"
				variant="ghost"
			>
				<SearchIcon data-icon="inline-start" />
				{label}
			</Button>
			<NamePicker
				kind={kind}
				onOpenChange={setOpen}
				onPick={onAdd}
				open={open}
				picked={picked}
			/>
		</>
	);
}

const PICKED = "bg-brand/20 ring-2 ring-brand-text hover:bg-brand/30";

export function ChipField({
	addLabel,
	kind,
	lookOf,
	onChange,
	options,
	value,
	...look
}: FieldLook & {
	addLabel: string;
	/** The list the other names are searched in; without one they are typed. */
	kind?: NameKind;
	/** The picture and the plain word of a name. */
	lookOf?: (name: string) => ChipLook;
	onChange: (value: string[]) => void;
	options: readonly string[];
	value: readonly string[];
}) {
	const names = [...new Set([...options, ...value])].filter((name) =>
		name.trim()
	);
	const toggle = (name: string) =>
		onChange(
			value.includes(name)
				? value.filter((other) => other !== name)
				: [...value.filter((other) => other.trim()), name]
		);
	const add = (name: string) => {
		if (!value.includes(name)) {
			toggle(name);
		}
	};
	return (
		<fieldset className="grid min-w-0 gap-1.5">
			<legend className="mb-1.5">
				<FieldLabel {...look} />
			</legend>
			<div className="flex flex-wrap items-center gap-1">
				{names.map((name) => {
					const on = value.includes(name);
					if (lookOf) {
						return (
							<OptionButton
								key={name}
								{...lookOf(name)}
								on={on}
								onClick={() => toggle(name)}
							/>
						);
					}
					return (
						<Button
							aria-pressed={on}
							className={cn(TOUCH_ROW, on && PICKED)}
							key={name}
							onClick={() => toggle(name)}
							size="sm"
							variant="outline"
						>
							{on ? <CheckIcon data-icon="inline-start" /> : null}
							{name}
						</Button>
					);
				})}
				{kind ? (
					<SearchedName
						kind={kind}
						label={addLabel}
						onAdd={add}
						picked={value}
					/>
				) : (
					<TypedName label={addLabel} onAdd={add} />
				)}
			</div>
		</fieldset>
	);
}
