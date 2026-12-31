"use client";

// The attributes of one weapon of a balance list (#1706): a value box each
// with how far it may go, a way back for each change (#1870), and the search
// to add one. It loads the attribute catalogue.
import { sameAttributes } from "@hype/contracts/balance/changes";
import {
	attributeProblem,
	attributeSpelling,
	type BalanceLimit,
	balanceLimit,
} from "@hype/contracts/balance/limits";
import {
	BALANCE_ATTRIBUTES_MAX,
	type BalanceAttribute,
	type BalanceListId,
} from "@hype/contracts/balance/lists";
import { statLine } from "@hype/contracts/balance/stat-words";
import {
	ATTRIBUTES,
	type AttributeInfo,
	attributeInfo,
} from "@hype/contracts/mvm/catalog/attributes";
import { searchIndex } from "@hype/contracts/mvm/catalog/search";
import { exactNumber } from "@hype/contracts/number-format";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { PlusIcon, Undo2Icon, XIcon } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { SearchPicker } from "@/components/mvm/options/search-picker";
import { StatLines } from "@/components/tf2/stat-lines";
import { liveRow, takenOut } from "@/lib/balance/draft";
import { attributeStart } from "@/lib/mvm/attribute-names";

const keyOf = (name: string) => name.trim().toLowerCase();

function rangeText({ max, min, only }: BalanceLimit): string {
	return only
		? `One of ${only.join(", ")}`
		: `From ${exactNumber(min)} to ${exactNumber(max)}`;
}

/** The value a new attribute starts with, inside its range. */
function startOf(name: string, limit: BalanceLimit): string {
	const start = Number(attributeStart(name)) || 0;
	const [first] = limit.only ?? [];
	return String(first ?? Math.min(Math.max(start, limit.min), limit.max));
}

function AttributeField({
	attribute,
	list,
	live,
	onChange,
	onRemove,
}: {
	attribute: BalanceAttribute;
	list: BalanceListId;
	live: readonly BalanceAttribute[];
	onChange: (value: string) => void;
	onRemove: () => void;
}) {
	const id = useId();
	const { name, value } = attribute;
	const info = attributeInfo(name);
	const limit = balanceLimit(list, name);
	const problem = attributeProblem(list, attribute, live);
	const old = liveRow(live, name);
	const isNumber = value !== "" && Number.isFinite(Number(value));
	const isEdited = !isNumber || Number(value) !== Number(old?.value);
	return (
		<li className="flex min-w-0 items-start gap-2 rounded-lg bg-tint p-2.5">
			<div className="grid min-w-0 flex-1 gap-1.5">
				<label className="min-w-0 text-sm" htmlFor={id}>
					<span className="font-medium">{info?.means ?? name}</span>
					{info ? (
						<span className="block break-words text-muted-foreground text-xs">
							{name}
						</span>
					) : null}
				</label>
				<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
					<Input
						aria-describedby={`${id}-note`}
						aria-invalid={problem ? true : undefined}
						className="w-28 tabular-nums"
						id={id}
						inputMode={limit && limit.min >= 0 ? "decimal" : undefined}
						onChange={(event) => onChange(event.target.value.trim())}
						value={value}
					/>
					{info && isNumber ? (
						<StatLines
							className="px-2 py-1"
							label="What it does"
							stats={[statLine(attribute)]}
						/>
					) : null}
				</div>
				<p
					className={
						problem
							? "text-destructive text-xs"
							: "text-muted-foreground text-xs"
					}
					id={`${id}-note`}
				>
					{problem ?? (limit ? rangeText(limit) : "Can only stay as it is")}
					{old
						? ` · now ${limit?.only ? old.value : exactNumber(old.value)}`
						: " · new"}
				</p>
			</div>
			<div className="flex shrink-0 max-sm:flex-col">
				{old && isEdited ? (
					<Button
						aria-label={`Undo ${name}`}
						className="pointer-coarse:size-11 max-sm:size-11"
						onClick={() => onChange(old.value)}
						size="icon-sm"
						variant="ghost"
					>
						<Undo2Icon />
					</Button>
				) : null}
				<Button
					aria-label={`Remove ${name}`}
					className="pointer-coarse:size-11 max-sm:size-11"
					onClick={onRemove}
					size="icon-sm"
					variant="ghost"
				>
					<XIcon />
				</Button>
			</div>
		</li>
	);
}

function AttributeSearch({
	list,
	names,
	onOpenChange,
	onPick,
	open,
}: {
	list: BalanceListId;
	names: readonly string[];
	onOpenChange: (open: boolean) => void;
	onPick: (name: string) => void;
	open: boolean;
}) {
	const index = useMemo(
		() =>
			searchIndex(
				ATTRIBUTES.filter(({ name }) => balanceLimit(list, name)),
				(info) => info
			),
		[list]
	);
	const rowOf = (info: AttributeInfo) => ({
		added: names.some((name) => keyOf(name) === keyOf(info.name)),
		badges: info.for,
		group: info.group,
		label: info.means,
		name: info.name,
	});
	return (
		<SearchPicker
			description="Search in plain words or by the game's own name."
			index={index}
			onOpenChange={onOpenChange}
			onPick={(info) => onPick(info.name)}
			open={open}
			placeholder="Faster shooting, more health…"
			rowOf={rowOf}
			title="Add a stat"
		/>
	);
}

/** A box for every attribute of the draft; `onChange` gets the whole set. */
export function AttributeFields({
	list,
	live,
	onChange,
	rows,
}: {
	list: BalanceListId;
	/** What the servers have for this weapon. */
	live: readonly BalanceAttribute[];
	onChange: (rows: BalanceAttribute[]) => void;
	rows: readonly BalanceAttribute[];
}) {
	const [searching, setSearching] = useState(false);
	const isFull = rows.length >= BALANCE_ATTRIBUTES_MAX;
	const add = (picked: string) => {
		const limit = balanceLimit(list, picked);
		if (limit) {
			// One the weapon has now comes back with the value it has.
			const name = attributeSpelling(list, picked);
			const row = liveRow(live, picked) ?? {
				name,
				value: startOf(picked, limit),
			};
			onChange([...rows, row]);
		}
	};
	return (
		<div className="grid gap-3">
			<ul className="grid gap-1.5">
				{rows.map((row) => (
					<AttributeField
						attribute={row}
						key={row.name}
						list={list}
						live={live}
						onChange={(value) =>
							onChange(
								rows.map((other) =>
									other.name === row.name ? { ...other, value } : other
								)
							)
						}
						onRemove={() =>
							onChange(rows.filter((other) => other.name !== row.name))
						}
					/>
				))}
				{takenOut(rows, live).map((row) => (
					<li
						className="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-tint px-2.5 py-1.5"
						key={`out-${row.name}`}
					>
						<p className="min-w-0 break-words text-muted-foreground text-sm">
							Removed: {statLine(row).text}
						</p>
						<Button
							disabled={isFull}
							onClick={() => onChange([...rows, row])}
							size="sm"
							variant="ghost"
						>
							Put back
						</Button>
					</li>
				))}
			</ul>
			<div className="flex flex-wrap gap-2">
				<Button
					disabled={isFull}
					onClick={() => setSearching(true)}
					variant="outline"
				>
					<PlusIcon data-icon="inline-start" />
					Add a stat
				</Button>
				{sameAttributes(rows, live) ? null : (
					<Button onClick={() => onChange([...live])} variant="ghost">
						Back to what is live
					</Button>
				)}
			</div>
			<AttributeSearch
				list={list}
				names={rows.map(({ name }) => name)}
				onOpenChange={setSearching}
				onPick={add}
				open={searching}
			/>
		</div>
	);
}
