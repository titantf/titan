"use client";

import { losesPrice } from "@hype/contracts/shop-currency";
import {
	composeItemFunction,
	ITEM_KIND_BY_ID,
	type ItemFunctionParts,
	type ItemKindId,
	itemKindFitsType,
	itemKindOf,
	parseItemFunction,
} from "@hype/contracts/staff-item-kinds";
import {
	diffStaffItem,
	STAFF_ITEM_DEFAULTS,
	STAFF_ITEM_FIELD_BY_KEY,
	type StaffItemFieldChange,
	type StaffItemValues,
	staffItemSalePrice,
} from "@hype/contracts/staff-item-registry";
import type {
	StaffItemSaveInput,
	StaffItemsMeta,
} from "@hype/contracts/staff-items";
import { useCallback, useMemo, useState } from "react";

import { seenValues } from "./item-conflict";
import { editableItemValues } from "./items-format";

export interface ItemFormState {
	/** The kind picker's choice. */
	kind: ItemKindId;
	/** The kind picker's inputs; the function string is written from them. */
	parts: ItemFunctionParts;
	/** The owner is typing the function string directly. */
	raw: boolean;
	values: StaffItemValues;
}

const startState = (values: StaffItemValues): ItemFormState => {
	const kind = itemKindOf(values.type, values.function);
	return {
		kind,
		parts: parseItemFunction(kind, values.function),
		raw: false,
		values,
	};
};

/** The first loadout slot an item of `type` fits, or none. */
const defaultSlot = (meta: StaffItemsMeta | undefined, type: string): number =>
	meta?.typeSlots[type]?.[0] ?? 0;

const slotFits = (
	meta: StaffItemsMeta | undefined,
	type: string,
	slot: number
): boolean => slot === 0 || (meta?.typeSlots[type] ?? []).includes(slot);

export interface ItemForm extends ItemFormState {
	/** Changed fields against what was loaded (or the defaults of a new item). */
	changes: StaffItemFieldChange[];
	dirty: boolean;
	/** The shop would hand the item out for nothing, or its price went to 0. */
	needsFreeConfirm: boolean;
	/** A changed field needs a written reason. */
	needsReason: boolean;
	/**
	 * The save was refused: these fields hold other values by now. What was
	 * typed stays, measured against them, so the next save knows them.
	 */
	rebase: (stored: Partial<StaffItemValues>) => void;
	/** Put the loaded values back. */
	reset: (values?: StaffItemValues) => void;
	/** The request body: only what changed and what it replaces, the function as kind and inputs. */
	saveBody: () => StaffItemSaveInput;
	set: <K extends keyof StaffItemValues>(
		key: K,
		value: StaffItemValues[K]
	) => void;
	setKind: (kind: ItemKindId) => void;
	setParts: (parts: ItemFunctionParts) => void;
	setRaw: (raw: boolean) => void;
	/** A changed field reaches copies players own. */
	touchesOwned: boolean;
}

/**
 * State of the Item Editor. `initial`: the stored values (edit) or the
 * starting values of a new item. `creating`: every value is new, so the
 * changes are measured against the defaults.
 */
export function useItemForm(
	initial: StaffItemValues,
	meta: StaffItemsMeta | undefined,
	creating: boolean
): ItemForm {
	const [base, setBase] = useState(() => editableItemValues(initial));
	const [state, setState] = useState(() => startState(base));
	const [loaded, setLoaded] = useState(initial);

	const set = useCallback<ItemForm["set"]>(
		(key, value) =>
			setState((current) => {
				const values = { ...current.values, [key]: value };
				if (key !== "type") {
					return { ...current, values };
				}
				// A new type: keep the slot only if it still fits, and move the
				// kind picker when its kind does not go with this type.
				const type = String(value);
				if (!slotFits(meta, type, values.loadoutSlot)) {
					values.loadoutSlot = defaultSlot(meta, type);
				}
				if (itemKindFitsType(current.kind, type) && current.kind !== "other") {
					return { ...current, values };
				}
				const kind = itemKindOf(type, "");
				if (kind === current.kind) {
					return { ...current, values };
				}
				values.function = "";
				return { ...current, kind, parts: {}, values };
			}),
		[meta]
	);

	const setKind = useCallback(
		(kind: ItemKindId) =>
			setState((current) => {
				const values = { ...current.values, function: "" };
				if (!itemKindFitsType(kind, values.type) || kind === "other") {
					values.type =
						kind === "other" && current.kind === "other"
							? values.type
							: (ITEM_KIND_BY_ID[kind].types[0] ?? values.type);
				}
				if (!slotFits(meta, values.type, values.loadoutSlot)) {
					values.loadoutSlot = defaultSlot(meta, values.type);
				} else if (values.loadoutSlot === 0) {
					values.loadoutSlot = defaultSlot(meta, values.type);
				}
				return { kind, parts: {}, raw: false, values };
			}),
		[meta]
	);

	const setParts = useCallback(
		(parts: ItemFunctionParts) =>
			setState((current) => ({
				...current,
				parts,
				values: {
					...current.values,
					function: composeItemFunction(current.kind, parts),
				},
			})),
		[]
	);

	const setRaw = useCallback(
		(raw: boolean) =>
			setState((current) => {
				if (raw) {
					return { ...current, raw };
				}
				// Back to the picker: read what was typed into its inputs.
				const kind = itemKindOf(current.values.type, current.values.function);
				return {
					...current,
					kind,
					parts: parseItemFunction(kind, current.values.function),
					raw,
				};
			}),
		[]
	);

	const reset = useCallback(
		(values?: StaffItemValues) => {
			const next = editableItemValues(values ?? initial);
			setBase(next);
			setState(startState(next));
		},
		[initial]
	);

	const rebase = useCallback(
		(stored: Partial<StaffItemValues>) =>
			setBase((current) => ({ ...current, ...stored })),
		[]
	);

	const compareTo = creating ? STAFF_ITEM_DEFAULTS : base;
	const changes = useMemo(
		() => diffStaffItem(compareTo, state.values),
		[compareTo, state.values]
	);
	const changed = (key: keyof StaffItemValues) =>
		changes.some((change) => change.field === key);
	const { price, sale } = state.values;
	const priceTouched =
		creating || changed("currencyPrice") || changed("price") || changed("sale");
	const zeroed = !creating && losesPrice(base, state.values);
	const free = price > 0 && staffItemSalePrice(price, sale) <= 0;

	const saveBody = useCallback((): StaffItemSaveInput => {
		const body: Record<string, unknown> = {};
		for (const change of changes) {
			body[change.field] = change.after;
		}
		if ("function" in body && !state.raw) {
			body.function = undefined;
			body.functionSpec = { ...state.parts, kind: state.kind };
		}
		if (!creating) {
			body.seen = seenValues(changes);
		}
		return body as StaffItemSaveInput;
	}, [changes, creating, state.kind, state.parts, state.raw]);

	// The item was read again with other values (somebody else saved it). A
	// form nobody typed in shows them; typed text stays, and its save is
	// checked against the values it started from.
	if (!creating && initial !== loaded) {
		setLoaded(initial);
		if (changes.length === 0) {
			reset();
		}
	}

	return {
		...state,
		changes,
		dirty: changes.length > 0,
		needsFreeConfirm: priceTouched && (zeroed || free),
		needsReason:
			creating ||
			changes.some(
				(change) => STAFF_ITEM_FIELD_BY_KEY[change.field].needsReason
			),
		rebase,
		reset,
		saveBody,
		set,
		setKind,
		setParts,
		setRaw,
		touchesOwned: changes.some(
			(change) => STAFF_ITEM_FIELD_BY_KEY[change.field].ownedConfirm
		),
	};
}
