// What the event form starts with, sends and refuses, for an event of everyone
// and for one of a guild alone (#6338), which has fewer fields.
import {
	type CampaignDraft,
	campaignInput,
	campaignProblem,
} from "./event-campaign-draft";
import { CAMPAIGN_FIELD_ID } from "./event-campaign-field";
import {
	editEventValues,
	guildEventValues,
	MAX_EVENT_TAGS,
	newEventValues,
	withAudience,
} from "./event-form-values";
import type { EventForEdit, EventFormValues } from "./types";

export const startValues = (
	initial: EventForEdit | undefined,
	forGuild: boolean,
	zone: string
): EventFormValues =>
	initial
		? editEventValues(initial, zone)
		: withAudience(newEventValues(new Date(), zone), forGuild);

/** The main host, or whoever creates the event: not one of its co-hosts. */
export const isMainHost = (
	initial: EventForEdit | undefined,
	meId: string | undefined
): boolean => !initial || (meId !== undefined && initial.hostId === meId);

/** The values to save; `saved` is the campaign as it was. */
export const valuesToSend = (
	values: EventFormValues,
	campaign: CampaignDraft | null,
	saved: CampaignDraft | null
): EventFormValues =>
	values.guildOnly
		? guildEventValues(values)
		: { ...values, campaign: campaignInput(campaign, saved, values.title) };

/** What is wrong with each field, in plain words (null: nothing). */
export const eventProblems = (
	values: EventFormValues,
	campaign: CampaignDraft | null,
	hours: number
): Record<string, string | null> => ({
	[CAMPAIGN_FIELD_ID]: values.guildOnly
		? null
		: campaignProblem(campaign, { hours, serverIp: values.serverIp }),
	tags:
		values.tags.length > MAX_EVENT_TAGS
			? `Use at most ${MAX_EVENT_TAGS} tags. A raid and each effect count as one.`
			: null,
	title: values.title.trim() ? null : "Enter a title.",
});

/** The number of the last step: a guild's event has three, staff see five. */
export const lastStepOf = (guildOnly: boolean, staff: boolean): number => {
	if (guildOnly) {
		return 3;
	}
	return staff ? 5 : 4;
};

/** The parts of the form that only some events or editors have. */
export const partsFor = ({
	admin,
	editing,
	guildOnly,
	mainHost,
	staff,
}: {
	admin: boolean;
	editing: boolean;
	guildOnly: boolean;
	mainHost: boolean;
	staff: boolean;
}) => ({
	/** May change the co-hosts. */
	coHosts: staff || mainHost,
	discord: !(editing || guildOnly),
	/** May pick another host. */
	host: staff && (admin || mainHost),
	repeat: admin && !guildOnly,
	/** Players are told that staff look at their event first. */
	review: !(staff || guildOnly),
	staffTools: staff && !guildOnly,
});
