"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Switch } from "@hype/ui/components/switch";
import { InfoIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ChangeEvent, useState } from "react";
import type { PickedPlayer } from "@/components/admin/pickers/player-field";
import { PictureField } from "@/components/core/picture-field";
import { SendError } from "@/components/core/send-error";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useHydrated } from "@/hooks/use-hydrated";
import { useKeptChoices } from "@/hooks/use-kept-choices";
import { useMe } from "@/hooks/use-me";
import { goBack } from "@/lib/go-back";
import { roleOf } from "@/lib/staff-role";
import { toViewerInput } from "@/lib/utc";
import { viewerZone, zonePlace } from "@/lib/zone";
import { EventBoostsEditor } from "./event-boosts-editor";
import {
	campaignDraft,
	campaignHours,
	campaignInput,
	campaignProblem,
	hasContracts,
} from "./event-campaign-draft";
import { CAMPAIGN_FIELD_ID, EventCampaignField } from "./event-campaign-field";
import { EventChallengeField } from "./event-challenge-field";
import { EventCoHostsField } from "./event-co-hosts-field";
import { EventContractsField, knownContracts } from "./event-contracts-field";
import { EventDiscordField } from "./event-discord-field";
import { EventEffectsField } from "./event-effects-field";
import { EventFeeNotice } from "./event-fee-notice";
import {
	DateTimeField,
	FieldBox,
	Section,
	SwitchField,
} from "./event-form-fields";
import {
	editEventValues,
	isAllDay,
	MAX_EVENT_TAGS,
	newEventValues,
	REPEAT_OPTIONS,
	repeatEndZone,
	saveErrorMessage,
	withDiscordEvent,
} from "./event-form-values";
import { EventHostField, pickedFromProfile } from "./event-host-field";
import { EventServerField } from "./event-server-field";
import { EventTagsInput } from "./event-tags-input";
import type {
	EventForEdit,
	EventFormValues,
	PublicProfile,
	RepeatInterval,
} from "./types";
import { type EventChoices, useEventDraft } from "./use-event-draft";
import { useEventFee } from "./use-event-fee";
import { useEventTimes } from "./use-event-times";
import { useSaveEvent } from "./use-save-event";

/** The form fields that hold any string (not null, not a fixed set), so an <Input> can edit them. */
type TextKey = {
	[K in keyof EventFormValues]-?: EventFormValues[K] extends string
		? string extends EventFormValues[K]
			? K
			: never
		: never;
}[keyof EventFormValues];

const NEW_EVENT_PLACE = "event-new";

/** The most of one reward item this role can give: staff only, root the most. */
function maxRewardOf(role: string | null | undefined): number {
	if (hasRole(role, "root")) {
		return 1_000_000;
	}
	return hasRole(role, "mod") ? 5 : 0;
}

/** Names the zone of the last day when it is not the editor's own (#5340). */
function repeatEndNote(
	lastDayZone: string,
	zone: string,
	hydrated: boolean
): string {
	const note = "Ignored if no repeat is selected. Max 200 occurrences.";
	return hydrated && lastDayZone !== zone
		? `${note} The last day in ${zonePlace(lastDayZone)}, where the event repeats.`
		: note;
}

/** Tells players that staff look at their event first. */
function ReviewNotice({ staff }: { staff: boolean }) {
	return staff ? null : (
		<Alert>
			<InfoIcon />
			<AlertDescription>
				Events created by players must go through a review process by the
				moderation team before they appear to the public in the calendar.
			</AlertDescription>
		</Alert>
	);
}

/** Create / edit form (legacy 5-step event_new / event_edit). */
export function EventForm({
	eventId,
	initial,
}: {
	eventId?: string;
	initial?: EventForEdit;
}) {
	const router = useRouter();
	const { data: me } = useMe();
	const staff = hasRole(roleOf(me), "mod");
	const admin = hasRole(roleOf(me), "admin");
	// The main host, or whoever creates the event: not one of its co-hosts.
	const mainHost = !initial || (!!me && initial.hostId === me.user.id);
	// The times are typed in the viewer's time zone, the same one for as long
	// as the form is open. The server doesn't know it, so the time inputs show
	// only once hydrated; until then they are empty and locked, and the state
	// (set up again in the browser) holds the saved times.
	const hydrated = useHydrated();
	const [zone] = useState(viewerZone);
	const [values, setValues] = useState<EventFormValues>(() =>
		initial ? editEventValues(initial, zone) : newEventValues(new Date(), zone)
	);
	const [hostPick, setHostPick] = useState<PickedPlayer | null>(() =>
		pickedFromProfile(initial?.host)
	);
	// The Workshop contracts on the event that the editor may see, by id.
	const [known] = useState(() => knownContracts(initial));
	// The event's own campaign: as it was saved, and as it is being edited.
	const [savedCampaign] = useState(() => campaignDraft(initial?.campaign));
	const [campaign, setCampaign] = useState(savedCampaign);
	const [coHosts, setCoHosts] = useState<PublicProfile[]>([]);
	const hours = campaignHours(values, zone);
	const set = <K extends keyof EventFormValues>(
		key: K,
		value: EventFormValues[K]
	) => setValues((v) => ({ ...v, [key]: value }));
	const allDay = isAllDay(values);
	const times = useEventTimes(values, setValues, zone);
	const clearDraft = useEventDraft(
		eventId,
		{ campaign, coHosts, hostPick, values },
		(kept) => {
			times.replace({ ...values, ...kept.values });
			setCampaign(kept.campaign);
			setCoHosts(kept.coHosts);
			setHostPick(kept.hostPick);
		}
	);
	useKeptChoices<EventChoices>(
		eventId ? null : NEW_EVENT_PLACE,
		hydrated,
		(kept) => {
			times.replace({ ...values, ...kept.values });
			setCampaign(kept.campaign ?? null);
			setCoHosts(kept.coHosts ?? []);
			setHostPick(kept.hostPick ?? null);
		}
	);
	// A scheduled raid on the event's server (#383): the `raid` tag.
	const isRaidTag = (tag: string) => tag.toLowerCase() === "raid";
	const raid = values.tags.some(isRaidTag);

	const form = useFormErrors();
	const setTags = (tags: string[]) => {
		set("tags", tags);
		form.clear("tags");
	};
	const setRaid = (on: boolean) =>
		setTags(
			on ? [...values.tags, "raid"] : values.tags.filter((t) => !isRaidTag(t))
		);
	// Players pay to create an event (#396); staff and edits are free.
	const fee = useEventFee({ editing: !!eventId, staff });
	const save = useSaveEvent(eventId, zone, initial, fee.price);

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

	/** A time input: as `textInput`, but empty and locked until hydrated. */
	const timeInput = (key: "endAt" | "startAt", id: string) => {
		const setTime = key === "startAt" ? times.setStart : times.setEnd;
		return {
			...textInput(key, id),
			onChange: (e: ChangeEvent<HTMLInputElement>) => {
				setTime(e.target.value);
				form.clear(id);
			},
			onNow: () => setTime(toViewerInput(Date.now(), zone)),
			value: hydrated ? values[key] : "",
		};
	};

	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() =>
					save.mutate(
						{
							...values,
							campaign: campaignInput(campaign, savedCampaign, values.title),
						},
						{ onSuccess: clearDraft }
					),
				() => ({
					[CAMPAIGN_FIELD_ID]: campaignProblem(campaign, {
						hours,
						serverIp: values.serverIp,
					}),
					tags:
						values.tags.length > MAX_EVENT_TAGS
							? `Use at most ${MAX_EVENT_TAGS} tags. A raid and each effect count as one.`
							: null,
					title: values.title.trim() ? null : "Enter a title.",
				})
			)}
		>
			<ReviewNotice staff={staff} />

			<Section step={1} title="Event details">
				{eventId ? null : (
					<EventDiscordField
						onFill={(event) => {
							times.replace(withDiscordEvent(values, event, zone));
							for (const id of ["title", "banner", "link", "from", "to"]) {
								form.clear(id);
							}
						}}
					/>
				)}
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
					label="Banner"
					note="A wide picture. Leave empty to show the map your event's Titan server is running, or a default background without one."
					wide
				>
					<PictureField
						id="banner"
						onChange={(address) => {
							set("banner", address);
							form.clear("banner");
						}}
						value={values.banner}
						{...form.invalid("banner")}
					/>
				</FieldBox>
				<FieldBox htmlFor="description" label="Details" wide>
					<MarkdownEditor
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
				<FieldBox
					error={form.error("serverIp")}
					htmlFor="ip"
					label="Server IP"
					note="Shows a Connect button. Pick a Titan server or type any address."
				>
					<EventServerField
						onChange={(address) => set("serverIp", address)}
						value={values.serverIp}
					/>
				</FieldBox>
				{staff && !hasContracts(campaign) ? (
					<FieldBox
						htmlFor="challenge"
						label="Existing campaign"
						note="Only to link a campaign that is already on the site. To make a new one, use Contracts below."
						wide
					>
						<EventChallengeField
							onChange={(id) => set("challengeSetId", id)}
							value={values.challengeSetId}
						/>
					</FieldBox>
				) : null}
				<EventHostField
					admin={admin}
					creating={!eventId}
					host={initial?.host ?? null}
					onHostChange={(player) => {
						setHostPick(player);
						set("hostId", player?.id ?? null);
					}}
					onSystemChange={(v) => set("system", v)}
					picked={hostPick}
					staff={staff && (admin || mainHost)}
					system={values.system}
				/>
				<EventCoHostsField
					canChange={staff || mainHost}
					hostId={values.hostId ?? me?.user.id ?? null}
					ids={values.coHostIds}
					initial={initial}
					meId={me?.user.id}
					onChange={(ids) => set("coHostIds", ids)}
					onPicked={(player) => setCoHosts((all) => [...all, player])}
					picked={coHosts}
				/>
				<FieldBox
					error={form.error("tags")}
					htmlFor="tags"
					label="Tags"
					note="Press Enter after each tag."
					wide
				>
					<EventTagsInput id="tags" onChange={setTags} value={values.tags} />
				</FieldBox>
				{staff ? (
					<>
						<SwitchField
							checked={raid}
							id="raid"
							label="Scheduled raid"
							note="A raid on the Titan server picked above: legends keep coming from start to end, and it is listed in game (!raids) and on the Raids page. Add a bonus below for its boost."
							onCheckedChange={setRaid}
						/>
						<EventEffectsField onChange={setTags} tags={values.tags} />
					</>
				) : null}
				<SwitchField
					checked={values.canRegister}
					id="registration"
					label="Registration"
					note="Users can indicate whether they are going, interested or cannot attend."
					onCheckedChange={(v) => set("canRegister", v)}
				/>
			</Section>

			<Section hint="(optional)" step={3} title="Contracts">
				<EventCampaignField
					draft={campaign}
					error={form.error(CAMPAIGN_FIELD_ID)}
					hours={hours}
					maxQuantity={maxRewardOf(roleOf(me))}
					onChange={(next) => {
						setCampaign(next);
						form.clear(CAMPAIGN_FIELD_ID);
					}}
					title={values.title}
				/>
				<EventContractsField
					ids={values.contractIds}
					known={known}
					onRemove={(id) =>
						set(
							"contractIds",
							values.contractIds.filter((c) => c !== id)
						)
					}
				/>
			</Section>

			{staff ? (
				<Section hint="(optional)" step={4} title="Bonuses">
					<EventBoostsEditor
						onChange={(boosts) => set("boosts", boosts)}
						value={values.boosts}
					/>
				</Section>
			) : null}

			<Section step={staff ? 5 : 4} title="Event time">
				<DateTimeField
					disabled={!hydrated}
					error={form.error("from")}
					label="From *"
					note={
						hydrated
							? `In your time zone (${zonePlace(zone)}). Everyone sees it in theirs.`
							: undefined
					}
					{...timeInput("startAt", "from")}
				/>
				<DateTimeField
					disabled={allDay || !hydrated}
					error={form.error("to")}
					label="To *"
					{...timeInput("endAt", "to")}
				/>
				<div className="flex items-center gap-3 md:col-span-2">
					<Switch
						checked={allDay}
						id="allday"
						onCheckedChange={times.setAllDay}
					/>
					<Label htmlFor="allday">All-day event</Label>
				</div>
			</Section>

			{admin ? (
				<Section step={6} title="Event repeat">
					<FieldBox htmlFor="repeat" label="Repeat">
						<OptionSelect
							id="repeat"
							onValueChange={(next) =>
								set("repeatInterval", next as RepeatInterval)
							}
							options={REPEAT_OPTIONS}
							value={values.repeatInterval}
						/>
					</FieldBox>
					<FieldBox
						htmlFor="repeat-end"
						label="End repeat"
						note={repeatEndNote(
							repeatEndZone(values, zone, initial),
							zone,
							hydrated
						)}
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

			<EventFeeNotice
				fee={fee}
				keep={{
					choices: {
						campaign,
						coHosts,
						hostPick,
						values,
					} satisfies EventChoices,
					place: NEW_EVENT_PLACE,
				}}
			/>

			<SendError error={save.error} say={saveErrorMessage} />
			<div className="flex justify-end gap-2">
				<Button
					onClick={() => {
						clearDraft();
						goBack(router, eventId ? `/events/${eventId}` : "/events");
					}}
					type="button"
					variant="ghost"
				>
					Cancel
				</Button>
				<Button
					busy={save.busy}
					disabled={!(hydrated && fee.canPay)}
					type="submit"
				>
					{eventId ? "Save" : "Create"}
				</Button>
			</div>
		</form>
	);
}
