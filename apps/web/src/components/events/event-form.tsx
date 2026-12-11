"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { NativeSelect } from "@hype/ui/components/native-select";
import { Switch } from "@hype/ui/components/switch";
import { useQuery } from "@tanstack/react-query";
import { InfoIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ChangeEvent } from "react";
import { useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

import { EventBoostsEditor } from "./event-boosts-editor";
import {
	DateTimeField,
	FieldBox,
	Section,
	SwitchField,
} from "./event-form-fields";
import {
	editEventValues,
	isAllDay,
	newEventValues,
	REPEAT_OPTIONS,
	withAllDay,
} from "./event-form-values";
import { EventTagsInput } from "./event-tags-input";
import { MarkdownField } from "./markdown-field";
import type {
	ChallengeSetOption,
	EventFormValues,
	RepeatInterval,
} from "./types";
import { useSaveEvent } from "./use-save-event";
import { toLocalInput } from "./utils";

/** The form fields that hold any string (not null, not a fixed set), so an <Input> can edit them. */
type TextKey = {
	[K in keyof EventFormValues]: EventFormValues[K] extends string
		? string extends EventFormValues[K]
			? K
			: never
		: never;
}[keyof EventFormValues];

/** Create / edit form (legacy 5-step event_new / event_edit). */
export function EventForm({
	eventId,
	initial,
}: {
	eventId?: string;
	initial?: EventFormValues;
}) {
	const router = useRouter();
	const { data: me } = useMe();
	const staff = hasRole(me?.user.role, "mod");
	const admin = hasRole(me?.user.role, "admin");
	const [values, setValues] = useState<EventFormValues>(() =>
		initial ? editEventValues(initial) : newEventValues()
	);
	const set = <K extends keyof EventFormValues>(
		key: K,
		value: EventFormValues[K]
	) => setValues((v) => ({ ...v, [key]: value }));
	const allDay = isAllDay(values);

	const challengeSets = useQuery({
		enabled: staff,
		queryFn: () =>
			api.get<{ items: ChallengeSetOption[] }>("/api/events/challenge-sets"),
		queryKey: ["events", "challenge-sets"],
	});

	const form = useFormErrors();
	const save = useSaveEvent(eventId);

	/** A validated text input: edits `key`, clears its error, marks it invalid. */
	const textInput = (key: TextKey, id: string = key) => ({
		id,
		onChange: (e: ChangeEvent<HTMLInputElement>) => {
			set(key, e.target.value);
			form.clear(id);
		},
		...form.invalid(id),
		value: values[key],
	});

	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() => save.mutate(values),
				() => ({ title: values.title.trim() ? null : "Enter a title." })
			)}
		>
			{staff ? null : (
				<Alert>
					<InfoIcon />
					<AlertDescription>
						Events created by players must go through a review process by the
						moderation team before they appear to the public in the calendar.
					</AlertDescription>
				</Alert>
			)}

			<Section step={1} title="Event details">
				<FieldBox
					error={form.error("title")}
					htmlFor="title"
					label="Title *"
					wide
				>
					<Input maxLength={120} required {...textInput("title")} />
				</FieldBox>
				<FieldBox
					error={form.error("banner")}
					htmlFor="banner"
					label="Banner URL"
					note="An https image URL. Leave empty for a default background."
					wide
				>
					<Input placeholder="https://" type="url" {...textInput("banner")} />
				</FieldBox>
				<FieldBox htmlFor="description" label="Details" wide>
					<MarkdownField
						id="description"
						maxLength={20_000}
						onChange={(v) => set("description", v)}
						placeholder="Describe your event (Markdown supported)"
						value={values.description}
					/>
				</FieldBox>
			</Section>

			<Section step={2} title="Additional details">
				<FieldBox error={form.error("link")} htmlFor="link" label="Link">
					<Input placeholder="https://" type="url" {...textInput("link")} />
				</FieldBox>
				<FieldBox htmlFor="ip" label="Server IP" note="Shows a Connect button.">
					<Input
						id="ip"
						onChange={(e) => set("serverIp", e.target.value)}
						placeholder="1.2.3.4:27015"
						value={values.serverIp}
					/>
				</FieldBox>
				{staff ? (
					<FieldBox
						htmlFor="challenge"
						label="Challenge"
						note="If this event is tied to a challenge set, indicate it here."
						wide
					>
						<NativeSelect
							id="challenge"
							onChange={(e) => set("challengeSetId", e.target.value || null)}
							value={values.challengeSetId ?? ""}
						>
							<option value="">-</option>
							{(challengeSets.data?.items ?? []).map((s) => (
								<option key={s.id} title={s.description ?? ""} value={s.id}>
									{s.category ? `${s.category}: ` : ""}
									{s.name}
								</option>
							))}
						</NativeSelect>
					</FieldBox>
				) : null}
				<FieldBox
					htmlFor="tags"
					label="Tags"
					note="Press Enter after each tag."
					wide
				>
					<EventTagsInput
						id="tags"
						onChange={(tags) => set("tags", tags)}
						value={values.tags}
					/>
				</FieldBox>
				<SwitchField
					checked={values.canRegister}
					id="registration"
					label="Registration"
					note="Users can indicate whether they are going, interested or cannot attend."
					onCheckedChange={(v) => set("canRegister", v)}
				/>
				{admin ? (
					<SwitchField
						checked={values.system}
						id="system"
						label="System"
						note="This event is hosted by nobody."
						onCheckedChange={(v) => set("system", v)}
					/>
				) : null}
			</Section>

			{staff ? (
				<Section hint="(optional)" step={3} title="Bonuses">
					<EventBoostsEditor
						onChange={(boosts) => set("boosts", boosts)}
						value={values.boosts}
					/>
				</Section>
			) : null}

			<Section step={staff ? 4 : 3} title="Event time">
				<DateTimeField
					error={form.error("from")}
					label="From *"
					onNow={() => set("startAt", toLocalInput(new Date()))}
					{...textInput("startAt", "from")}
				/>
				<DateTimeField
					disabled={allDay}
					error={form.error("to")}
					label="To *"
					onNow={() => set("endAt", toLocalInput(new Date()))}
					{...textInput("endAt", "to")}
				/>
				<div className="flex items-center gap-3 md:col-span-2">
					<Switch
						checked={allDay}
						id="allday"
						onCheckedChange={(v) => setValues((s) => withAllDay(s, v))}
					/>
					<Label htmlFor="allday">All-day event</Label>
				</div>
			</Section>

			{admin ? (
				<Section step={staff ? 5 : 4} title="Event repeat">
					<FieldBox htmlFor="repeat" label="Repeat">
						<NativeSelect
							id="repeat"
							onChange={(e) =>
								set("repeatInterval", e.target.value as RepeatInterval)
							}
							value={values.repeatInterval}
						>
							{REPEAT_OPTIONS.map((o) => (
								<option key={o.value} value={o.value}>
									{o.label}
								</option>
							))}
						</NativeSelect>
					</FieldBox>
					<FieldBox
						htmlFor="repeat-end"
						label="End repeat"
						note="Ignored if no repeat is selected. Max 200 occurrences."
					>
						<Input
							disabled={values.repeatInterval === "none"}
							id="repeat-end"
							onChange={(e) => set("repeatEnd", e.target.value || null)}
							type="date"
							value={values.repeatEnd ?? ""}
						/>
					</FieldBox>
				</Section>
			) : null}

			<div className="flex justify-end gap-2">
				<Button onClick={() => router.back()} type="button" variant="ghost">
					Cancel
				</Button>
				<Button disabled={save.isPending} type="submit">
					{eventId ? "Save" : "Create"}
				</Button>
			</div>
		</form>
	);
}
