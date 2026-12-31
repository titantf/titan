"use client";

import {
	SPONSOR_LINE_LIMITS,
	SPONSOR_SURFACES,
	type SponsorLineInput,
	type StaffSponsorLine,
} from "@hype/contracts/sponsor-lines";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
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
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { type ReactNode, useId } from "react";

import { ZonedDateTimeField } from "@/components/admin/news/utc-field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useRecordDraft } from "@/hooks/use-record-draft";

import {
	daysAfter,
	SURFACE_LABELS,
	sponsorDraftErrors,
	sponsorDraftOf,
	sponsorInputOf,
	withSurface,
} from "./draft";

/** One text field: its label, box, and mistake or hint. */
function TextField({
	error,
	hint,
	id,
	invalid,
	label,
	maxLength,
	onChange,
	placeholder,
	required = true,
	value,
}: {
	error: ReactNode;
	hint?: string;
	id: string;
	invalid: { "aria-describedby"?: string; "aria-invalid"?: true };
	label: string;
	maxLength: number;
	onChange: (value: string) => void;
	placeholder?: string;
	required?: boolean;
	value: string;
}) {
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Input
				autoComplete="off"
				id={id}
				maxLength={maxLength}
				onChange={(e) => onChange(e.target.value)}
				placeholder={placeholder}
				required={required}
				value={value}
				{...invalid}
			/>
			{error ?? (hint ? <FieldDescription>{hint}</FieldDescription> : null)}
		</Field>
	);
}

/**
 * Book a sponsor line, or change `line` (/admin/sponsor-lines,
 * titantf/titan#99). A dialog on a computer, a drawer on a phone. Mount it
 * when it opens: the fields start from `line` once.
 */
export function SponsorLineForm({
	busy,
	line,
	onClose,
	onSave,
}: {
	busy: boolean;
	line?: StaffSponsorLine;
	onClose: () => void;
	/** `saved` drops the draft. */
	onSave: (input: SponsorLineInput, saved: () => void) => void;
}) {
	const id = useId();
	const ids = {
		endsAt: `${id}-ends`,
		href: `${id}-href`,
		note: `${id}-note`,
		price: `${id}-price`,
		sponsor: `${id}-sponsor`,
		startsAt: `${id}-starts`,
		surfaces: `${id}-surfaces`,
		text: `${id}-text`,
	};
	const { clearDraft, draft, setDraft } = useRecordDraft(
		"staff-sponsor-line",
		line?.id,
		() => sponsorDraftOf(line)
	);
	const form = useFormErrors();
	const set = (field: keyof typeof ids, patch: Partial<typeof draft>) => {
		setDraft((d) => ({ ...d, ...patch }));
		form.clear(ids[field]);
	};
	const send = () => {
		const input = sponsorInputOf(draft, line);
		if (input) {
			onSave(input, clearDraft);
		}
	};
	const checks = () => {
		const errors = sponsorDraftErrors(draft);
		return {
			[ids.endsAt]: errors.endsAt,
			[ids.href]: errors.href,
			[ids.price]: errors.price,
			[ids.sponsor]: errors.sponsor,
			[ids.surfaces]: errors.surfaces,
			[ids.text]: errors.text,
		};
	};
	const text = (field: "href" | "price" | "sponsor" | "text") => ({
		error: form.error(ids[field]),
		id: ids[field],
		invalid: form.invalid(ids[field]),
		maxLength: SPONSOR_LINE_LIMITS[field],
		onChange: (value: string) => set(field, { ...draft, [field]: value }),
		value: draft[field],
	});
	const after = (label: string, days: number) => ({
		hint: `Set the end to ${label} after the start`,
		label,
		value: () => daysAfter(draft.startsAt, days) || draft.endsAt,
	});
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent className="sm:max-w-2xl">
				<form
					className="grid gap-4"
					noValidate
					onSubmit={form.onSubmit(send, checks)}
				>
					<DialogHeader>
						<DialogTitle>
							{line ? `Edit ${line.sponsor}` : "Book a sponsor line"}
						</DialogTitle>
						<DialogDescription>
							{line
								? "A changed line stops showing until an admin approves it again."
								: "Only for a sponsor who ordered it. It shows after an admin approves it."}
						</DialogDescription>
					</DialogHeader>
					<TextField
						{...text("sponsor")}
						hint={`Up to ${SPONSOR_LINE_LIMITS.sponsor} characters, shown right after the word Sponsor.`}
						label="Sponsor"
					/>
					<TextField
						{...text("text")}
						hint={`Up to ${SPONSOR_LINE_LIMITS.text} characters, on one line.`}
						label="Message"
					/>
					<TextField
						{...text("href")}
						hint="The page a player opens. In game it is shown as text."
						label="Link"
						placeholder="https://example.com"
					/>
					<fieldset className="grid gap-1" id={ids.surfaces} tabIndex={-1}>
						<legend className="mb-2 font-medium text-sm">Where it shows</legend>
						{SPONSOR_SURFACES.map((surface) => (
							<div className="flex min-h-10 items-center gap-3" key={surface}>
								<Checkbox
									checked={draft.surfaces.includes(surface)}
									id={`${ids.surfaces}-${surface}`}
									onCheckedChange={(on) =>
										set("surfaces", {
											surfaces: withSurface(
												draft.surfaces,
												surface,
												on === true
											),
										})
									}
								/>
								<Label htmlFor={`${ids.surfaces}-${surface}`}>
									{SURFACE_LABELS[surface]}
								</Label>
							</div>
						))}
						{form.error(ids.surfaces)}
					</fieldset>
					<div className="grid gap-4 sm:grid-cols-2">
						<ZonedDateTimeField
							error={form.error(ids.startsAt)}
							id={ids.startsAt}
							invalid={form.invalid(ids.startsAt)}
							label="Starts"
							onChange={(startsAt) => set("startsAt", { startsAt })}
							quick={[]}
							value={draft.startsAt}
							zone={draft.zone}
						/>
						<ZonedDateTimeField
							error={form.error(ids.endsAt)}
							id={ids.endsAt}
							invalid={form.invalid(ids.endsAt)}
							label="Ends"
							onChange={(endsAt) => set("endsAt", { endsAt })}
							quick={[after("1 week", 7), after("30 days", 30)]}
							value={draft.endsAt}
							zone={draft.zone}
						/>
					</div>
					<TextField
						{...text("price")}
						hint="What was agreed and how it is paid. Only staff see this."
						label="Price"
					/>
					<Field>
						<FieldLabel htmlFor={ids.note}>Note (optional)</FieldLabel>
						<Textarea
							id={ids.note}
							maxLength={SPONSOR_LINE_LIMITS.note}
							onChange={(e) => set("note", { note: e.target.value })}
							rows={2}
							value={draft.note}
						/>
						<FieldDescription>
							Who asked for it and the ticket number. Only staff see this.
						</FieldDescription>
					</Field>
					<DialogFooter>
						<Button
							onClick={() => {
								clearDraft();
								onClose();
							}}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={busy} type="submit">
							{busy ? "Saving…" : "Save"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
