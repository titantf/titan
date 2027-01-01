"use client";

import {
	HUNT_LIMITS,
	type HuntItem,
	type StaffHunt,
} from "@hype/contracts/hunt";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { RadioGroup, RadioGroupItem } from "@hype/ui/components/radio-group";
import { useId } from "react";

import { ItemPicture } from "@/components/items/item-picture";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useRecordDraft } from "@/hooks/use-record-draft";

import {
	type HuntDraft,
	type HuntDraftInput,
	huntDraftErrors,
	huntDraftOf,
	huntSaveOf,
	prizeChoices,
} from "./draft";

/** The choice of no prize; a radio needs a value of its own. */
const NONE = "none";

/** The Iconic items that can be the prize, with their pictures. */
function PrizePicker({
	choices,
	labelId,
	onChange,
	value,
}: {
	choices: readonly HuntItem[];
	labelId: string;
	onChange: (itemId: string) => void;
	value: string;
}) {
	const id = useId();
	return (
		<RadioGroup
			aria-labelledby={labelId}
			className="max-h-72 gap-1 overflow-y-auto"
			onValueChange={(next) => onChange(next === NONE ? "" : String(next))}
			value={value || NONE}
		>
			<label
				className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm hover:bg-muted has-data-checked:bg-muted"
				htmlFor={`${id}-none`}
			>
				<RadioGroupItem id={`${id}-none`} value={NONE} />
				No prize yet
			</label>
			{choices.map((item) => (
				<label
					className="flex min-h-16 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 text-sm hover:bg-muted has-data-checked:bg-muted"
					htmlFor={`${id}-${item.itemId}`}
					key={item.itemId}
				>
					<RadioGroupItem id={`${id}-${item.itemId}`} value={item.itemId} />
					<ItemPicture
						alt=""
						className="size-12 shrink-0 object-contain"
						item={item}
						preview={false}
						size={48}
					/>
					<span className="min-w-0 break-words font-medium">{item.name}</span>
				</label>
			))}
		</RadioGroup>
	);
}

/**
 * Write a hunt, or change `hunt` before it starts (/admin/hunts, #387). A
 * dialog on a computer, a drawer on a phone. Mount it when it opens: the
 * fields start from `hunt` once.
 */
export function HuntForm({
	busy,
	hunt,
	onClose,
	onSave,
	prizes,
}: {
	busy: boolean;
	hunt?: StaffHunt;
	onClose: () => void;
	/** `onSaved` drops what was typed: call it once the hunt is saved. */
	onSave: (input: Partial<HuntDraftInput>, onSaved: () => void) => void;
	prizes: readonly HuntItem[];
}) {
	const id = useId();
	const ids = { gap: `${id}-gap`, name: `${id}-name`, prize: `${id}-prize` };
	const { clearDraft, draft, setDraft, start } = useRecordDraft(
		"staff-hunt",
		hunt?.number,
		() => huntDraftOf(hunt)
	);
	const form = useFormErrors();
	const set = (field: keyof HuntDraft, value: string) =>
		setDraft((old) => ({ ...old, [field]: value }));
	const checks = () => {
		const errors = huntDraftErrors(draft);
		return { [ids.gap]: errors.gap, [ids.name]: errors.name };
	};
	const choices = prizeChoices(prizes, hunt?.prize);
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent className="sm:max-w-lg">
				<form
					className="grid gap-4"
					noValidate
					onSubmit={form.onSubmit(
						() => onSave(huntSaveOf(draft, hunt && start), clearDraft),
						checks
					)}
				>
					<DialogHeader>
						<DialogTitle>{hunt ? `Edit ${hunt.name}` : "New hunt"}</DialogTitle>
						<DialogDescription>
							Players see nothing until you start it.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={ids.name}>Name</FieldLabel>
						<Input
							autoComplete="off"
							id={ids.name}
							maxLength={HUNT_LIMITS.name.max}
							onChange={(e) => {
								set("name", e.target.value);
								form.clear(ids.name);
							}}
							required
							value={draft.name}
							{...form.invalid(ids.name)}
						/>
						{form.error(ids.name) ?? (
							<FieldDescription>
								Players see it on the hunt page.
							</FieldDescription>
						)}
					</Field>
					<Field>
						<FieldLabel htmlFor={ids.gap}>Minutes between cards</FieldLabel>
						<Input
							autoComplete="off"
							id={ids.gap}
							inputMode="numeric"
							onChange={(e) => {
								set("gap", e.target.value);
								form.clear(ids.gap);
							}}
							required
							value={draft.gap}
							{...form.invalid(ids.gap)}
						/>
						{form.error(ids.gap) ?? (
							<FieldDescription>
								From one find to the next card. 120 is two hours.
							</FieldDescription>
						)}
					</Field>
					<div className="grid gap-2">
						<p className="font-medium text-sm" id={ids.prize}>
							Prize
						</p>
						<PrizePicker
							choices={choices}
							labelId={ids.prize}
							onChange={(itemId) => set("prizeItemId", itemId)}
							value={draft.prizeItemId}
						/>
						<p className="text-muted-foreground text-sm">
							{choices.length === 0
								? "No Iconic item is free. Make one first, then pick it here."
								: "Iconic items nobody has or had. A hunt needs one to start."}
						</p>
					</div>
					<DialogFooter>
						<Button
							className="h-10 px-4"
							onClick={() => {
								clearDraft();
								onClose();
							}}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={busy} className="h-10 px-4" type="submit">
							{busy ? "Saving…" : "Save"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
