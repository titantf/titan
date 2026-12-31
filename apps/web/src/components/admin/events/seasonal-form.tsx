"use client";

import {
	SEASONAL_EVENT_LIMITS,
	type SeasonalEventInput,
	type StaffSeasonalEvent,
} from "@hype/contracts/seasonal-events";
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
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Switch } from "@hype/ui/components/switch";
import { Textarea } from "@hype/ui/components/textarea";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useId } from "react";

import { ZonedDateTimeField } from "@/components/admin/news/utc-field";
import { seasonalDates } from "@/components/events/seasonal-dates";
import { SeasonalArt } from "@/components/events/seasonal-events";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useRecordDraft } from "@/hooks/use-record-draft";

import {
	daysAfter,
	SEASONAL_KIND_CHOICES,
	type SeasonalLinkDraft,
	seasonalDraftErrors,
	seasonalDraftOf,
	seasonalInputOf,
	withLinkRow,
} from "./seasonal-draft";

/** The links of an event: a name and an address each. */
function LinkRows({
	links,
	onChange,
}: {
	links: SeasonalLinkDraft[];
	onChange: (links: SeasonalLinkDraft[]) => void;
}) {
	const set = (key: number, patch: Partial<SeasonalLinkDraft>) =>
		onChange(links.map((l) => (l.key === key ? { ...l, ...patch } : l)));
	return (
		<div className="grid gap-2">
			{links.map((link, index) => (
				<div className="flex items-center gap-2" key={link.key}>
					<Input
						aria-label={`Name of link ${index + 1}`}
						className="flex-1"
						maxLength={SEASONAL_EVENT_LIMITS.label}
						onChange={(e) => set(link.key, { label: e.target.value })}
						placeholder="Advent calendar"
						value={link.label}
					/>
					<Input
						aria-label={`Address of link ${index + 1}`}
						className="flex-1"
						maxLength={SEASONAL_EVENT_LIMITS.href}
						onChange={(e) => set(link.key, { href: e.target.value })}
						placeholder="/advent"
						value={link.href}
					/>
					<Button
						aria-label={`Remove link ${index + 1}`}
						onClick={() => onChange(links.filter((l) => l.key !== link.key))}
						size="icon"
						type="button"
						variant="ghost"
					>
						<Trash2Icon />
					</Button>
				</div>
			))}
			{links.length < SEASONAL_EVENT_LIMITS.links ? (
				<Button
					className="justify-self-start"
					onClick={() => onChange(withLinkRow(links))}
					size="sm"
					type="button"
					variant="secondary"
				>
					<PlusIcon /> Add a link
				</Button>
			) : null}
		</div>
	);
}

/**
 * Add a seasonal event, or change `event` (/admin/seasonal-events,
 * titantf/titan#144). A dialog on a computer, a drawer on a phone. Mount it
 * when it opens: the fields start from `event` once.
 */
export function SeasonalEventForm({
	busy,
	event,
	onClose,
	onSave,
}: {
	busy: boolean;
	event?: StaffSeasonalEvent;
	onClose: () => void;
	/** `saved` drops the draft. */
	onSave: (input: SeasonalEventInput, saved: () => void) => void;
}) {
	const id = useId();
	const ids = {
		banner: `${id}-banner`,
		endsAt: `${id}-ends`,
		kind: `${id}-kind`,
		links: `${id}-links`,
		published: `${id}-published`,
		rewards: `${id}-rewards`,
		startsAt: `${id}-starts`,
		summary: `${id}-summary`,
		title: `${id}-title`,
	};
	const { clearDraft, draft, setDraft } = useRecordDraft(
		"staff-seasonal-event",
		event?.id,
		() => seasonalDraftOf(event)
	);
	const form = useFormErrors();
	const set = (field: keyof typeof ids, patch: Partial<typeof draft>) => {
		setDraft((d) => ({ ...d, ...patch }));
		form.clear(ids[field]);
	};
	const send = () => {
		const input = seasonalInputOf(draft, event);
		if (input) {
			onSave(input, clearDraft);
		}
	};
	const dates = seasonalDraftErrors(draft).endsAt
		? null
		: seasonalInputOf(draft, event);
	const checks = () => {
		const errors = seasonalDraftErrors(draft);
		return {
			[ids.banner]: errors.banner,
			[ids.endsAt]: errors.endsAt,
			[ids.links]: errors.links,
			[ids.rewards]: errors.rewards,
			[ids.summary]: errors.summary,
			[ids.title]: errors.title,
		};
	};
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
							{event ? `Edit ${event.title}` : "Add a seasonal event"}
						</DialogTitle>
						<DialogDescription>
							What players read on the Seasonal events page.
						</DialogDescription>
					</DialogHeader>
					<div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
						<Field>
							<FieldLabel htmlFor={ids.title}>Title</FieldLabel>
							<Input
								id={ids.title}
								maxLength={SEASONAL_EVENT_LIMITS.title}
								onChange={(e) => set("title", { title: e.target.value })}
								placeholder="Halloween 2027"
								required
								value={draft.title}
								{...form.invalid(ids.title)}
							/>
							{form.error(ids.title)}
						</Field>
						<Field>
							<FieldLabel htmlFor={ids.kind}>Kind</FieldLabel>
							<OptionSelect
								id={ids.kind}
								onValueChange={(kind) => set("kind", { kind })}
								options={SEASONAL_KIND_CHOICES}
								value={draft.kind}
							/>
						</Field>
					</div>
					<div className="grid gap-4 sm:grid-cols-2">
						<ZonedDateTimeField
							error={form.error(ids.startsAt)}
							id={ids.startsAt}
							invalid={form.invalid(ids.startsAt)}
							label="Starts"
							onChange={(startsAt) => set("startsAt", { startsAt })}
							quick={[]}
							showUtc
							value={draft.startsAt}
							zone={draft.zone}
						/>
						<ZonedDateTimeField
							error={form.error(ids.endsAt)}
							id={ids.endsAt}
							invalid={form.invalid(ids.endsAt)}
							label="Ends"
							onChange={(endsAt) => set("endsAt", { endsAt })}
							quick={[after("1 week", 7), after("2 weeks", 14)]}
							showUtc
							value={draft.endsAt}
							zone={draft.zone}
						/>
					</div>
					<p className="text-muted-foreground text-sm">
						The site shows the days in UTC: for a last day of 7 November, end at
						00:00 UTC on 8 November.
						{dates ? ` Players see "${seasonalDates(dates)}".` : null}
					</p>
					<Field>
						<FieldLabel htmlFor={ids.summary}>Summary</FieldLabel>
						<Textarea
							id={ids.summary}
							maxLength={SEASONAL_EVENT_LIMITS.summary}
							onChange={(e) => set("summary", { summary: e.target.value })}
							required
							rows={3}
							value={draft.summary}
							{...form.invalid(ids.summary)}
						/>
						{form.error(ids.summary)}
					</Field>
					<Field>
						<FieldLabel htmlFor={ids.rewards}>Rewards</FieldLabel>
						<Textarea
							id={ids.rewards}
							onChange={(e) => set("rewards", { rewards: e.target.value })}
							rows={3}
							value={draft.rewards}
							{...form.invalid(ids.rewards)}
						/>
						{form.error(ids.rewards) ?? (
							<FieldDescription>
								One per line. Leave it empty when there are none.
							</FieldDescription>
						)}
					</Field>
					<fieldset className="grid gap-2" id={ids.links} tabIndex={-1}>
						<legend className="mb-2 font-medium text-sm">Links</legend>
						<LinkRows
							links={draft.links}
							onChange={(links) => set("links", { links })}
						/>
						{form.error(ids.links)}
					</fieldset>
					<Field>
						<FieldLabel htmlFor={ids.banner}>Picture</FieldLabel>
						<Input
							autoComplete="off"
							id={ids.banner}
							maxLength={SEASONAL_EVENT_LIMITS.href}
							onChange={(e) => set("banner", { banner: e.target.value })}
							placeholder="/landing/scenes/halloween.webp"
							value={draft.banner}
							{...form.invalid(ids.banner)}
						/>
						{form.error(ids.banner) ?? (
							<FieldDescription>
								A wide picture on this site or an https address. Without one,
								Lunar New Year shows the red packet.
							</FieldDescription>
						)}
						<SeasonalArt
							className="aspect-video w-full max-w-64 rounded-xl"
							event={{
								banner: draft.banner.trim(),
								id: event?.id ?? "new",
								kind: draft.kind,
							}}
						/>
					</Field>
					<div className="flex min-h-10 items-center gap-3">
						<Switch
							checked={draft.published}
							id={ids.published}
							onCheckedChange={(published) => set("published", { published })}
						/>
						<Label htmlFor={ids.published}>Players can see it</Label>
					</div>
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
