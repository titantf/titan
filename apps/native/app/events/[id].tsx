import type { EventDetail, RsvpResponse } from "@hype/contracts/events";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native/button";
import { useToast } from "heroui-native/toast";
import { useEffect, useState } from "react";
import { Image, Linking, Platform, ScrollView, Text, View } from "react-native";

import { ForumText } from "@/components/forum/forum-text";
import {
	Avatar,
	InfoRow,
	Pill,
	Refresh,
	SectionTitle,
	Segmented,
	StateView,
} from "@/components/ui";
import { useApi } from "@/hooks/use-api";
import { useConnect } from "@/hooks/use-connect";
import { useUserId } from "@/hooks/use-me";
import { useNow } from "@/hooks/use-now";
import { useRsvp } from "@/hooks/use-rsvp";
import { announceOnIos } from "@/lib/announce";
import { assetUrl, isNotFound } from "@/lib/api";
import {
	connectUrlFor,
	type EventPhase,
	eventPerks,
	eventPhase,
	eventPlace,
	eventTimes,
	RSVP_LABEL,
	shownTags,
} from "@/lib/events";
import { formatCountdown, formatDateTime, plural } from "@/lib/format";
import {
	cancelEventReminder,
	followEvent,
	getEventReminder,
	scheduleEventReminder,
} from "@/lib/push";
import {
	type FollowedEvent,
	REMINDER_MINUTES,
	reminderFailureCopy,
} from "@/lib/push-state";
import { paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function useReminder(event: FollowedEvent & { id: string }) {
	const { toast } = useToast();
	const [at, setAt] = useState<string | null>(null);
	const { deleted, id, startAt, title } = event;
	useEffect(() => {
		followEvent(id, { deleted, startAt, title })
			.then(() => getEventReminder(id))
			.then((r) => setAt(r?.at ?? null))
			.catch(() => setAt(null));
	}, [deleted, id, startAt, title]);
	// A second tap while the first is still scheduling is ignored (and the
	// button is disabled), so one tap = one reminder.
	const [busy, setBusy] = useState(false);
	const toggle = async () => {
		if (busy) {
			return;
		}
		setBusy(true);
		try {
			if (at) {
				await cancelEventReminder(event.id);
				setAt(null);
				announceOnIos("Reminder removed");
				toast.show({ label: "Reminder removed" });
				return;
			}
			const result = await scheduleEventReminder(event, REMINDER_MINUTES);
			if (result.ok) {
				setAt(result.at.toISOString());
				const label = `We'll remind you at ${formatDateTime(result.at)}`;
				announceOnIos(label);
				toast.show({ label, variant: "success" });
			} else {
				const copy = reminderFailureCopy(result.reason);
				announceOnIos(copy.label);
				toast.show({
					actionLabel: copy.action === "settings" ? "Open settings" : undefined,
					label: copy.label,
					onActionPress:
						copy.action === "settings"
							? ({ hide }) => {
									hide();
									Linking.openSettings().catch(() => undefined);
								}
							: undefined,
					variant: "warning",
				});
			}
		} finally {
			setBusy(false);
		}
	};
	return { at, busy, toggle };
}

type EventView = EventDetail["event"];

function RsvpSection({
	event,
	signedIn,
	started,
}: {
	event: EventView;
	signedIn: boolean;
	started: boolean;
}) {
	const rsvp = useRsvp();
	const setRsvp = (response: RsvpResponse) =>
		rsvp.mutate({
			id: event.id,
			response: event.myRsvp === response ? null : response,
		});
	return (
		<>
			<SectionTitle
				action={
					<Text className="text-muted text-xs">
						{event.counts.yes} going · {event.counts.maybe} maybe
					</Text>
				}
			>
				Your RSVP
			</SectionTitle>
			<View className="px-4">
				{signedIn ? (
					<Segmented<RsvpResponse | "none">
						onChange={(value) => {
							if (value !== "none") {
								setRsvp(value);
							}
						}}
						options={(["yes", "maybe", "no"] as const).map((value) => ({
							label: RSVP_LABEL[value],
							value,
						}))}
						value={event.myRsvp ?? "none"}
					/>
				) : (
					<Text className="text-muted text-sm">
						Sign in on the Me tab to RSVP.
					</Text>
				)}
				{!started && (event.myRsvp === "yes" || event.myRsvp === "maybe") ? (
					<Text className="pt-2 text-muted text-xs">
						We will remind you 30 minutes before it starts.
					</Text>
				) : null}
			</View>
		</>
	);
}

function EventActions({
	event,
	phase,
	server,
}: {
	event: EventView;
	phase: EventPhase;
	server: EventDetail["server"];
}) {
	const reminder = useReminder(event);
	const connector = useConnect();
	const connect = connectUrlFor(event.serverIp);
	const place = eventPlace(event);
	const seats = server?.online
		? ` · ${server.players}/${server.slots}`
		: " · offline";
	return (
		<View className="gap-2 px-4 pt-5">
			{/* Local reminders need a phone: none on the web target. A guild's
			    event has only the one we send: it stops when a member leaves. */}
			{phase !== "upcoming" ||
			event.deleted ||
			event.guild ||
			Platform.OS === "web" ? null : (
				<Button
					accessibilityHint={`Schedules a notification on this device ${REMINDER_MINUTES} minutes before the start`}
					className="h-auto min-h-12"
					isDisabled={reminder.busy}
					onPress={() => {
						reminder.toggle().catch(() => undefined);
					}}
					variant="secondary"
				>
					<Button.Label className="shrink text-center">
						{reminder.at
							? `Reminder at ${formatDateTime(reminder.at)} · remove`
							: `Remind me ${REMINDER_MINUTES} min before`}
					</Button.Label>
				</Button>
			)}
			{connect && phase !== "ended" && !event.deleted ? (
				<Button
					accessibilityHint="Opens Steam and joins the event server, or shows the address to copy"
					onPress={() => {
						connector.connect(connect).catch(() => undefined);
					}}
				>
					<Button.Label>Join server{server ? seats : ""}</Button.Label>
				</Button>
			) : null}
			{place && phase !== "ended" && !event.deleted ? (
				<Button
					accessibilityHint={place.label}
					onPress={() => {
						Linking.openURL(place.url).catch(() => undefined);
					}}
				>
					<Button.Label>Open link</Button.Label>
				</Button>
			) : null}
		</View>
	);
}

function EventHeader({
	event,
	phase,
}: {
	event: EventView;
	phase: EventPhase;
}) {
	const banner = assetUrl(event.banner);
	return (
		<>
			<Stack.Screen options={{ title: event.title }} />
			{banner ? (
				<Image
					accessibilityIgnoresInvertColors
					className="aspect-[16/7] w-full bg-surface"
					resizeMode="cover"
					source={{ uri: banner }}
				/>
			) : null}
			<View className="gap-2 px-4 pt-4">
				<View className="flex-row flex-wrap items-center gap-2">
					{phase === "live" && !event.deleted ? (
						<Pill inverted>Live now</Pill>
					) : null}
					{phase === "ended" ? <Pill>Ended</Pill> : null}
					{event.guild ? <Pill>Guild only</Pill> : null}
					{event.pending && !event.deleted ? <Pill>Pending review</Pill> : null}
					{shownTags(event.tags).map((tag) => (
						<Pill key={tag}>{tag}</Pill>
					))}
				</View>
				<Text
					accessibilityRole="header"
					className="font-bold text-2xl text-foreground"
				>
					{event.title}
				</Text>
				{event.host ? (
					<View className="flex-row items-center gap-2">
						<Avatar size={20} uri={event.host.avatar} />
						<Text className="flex-1 text-muted text-sm">
							Hosted by {event.host.name}
						</Text>
					</View>
				) : null}
			</View>
		</>
	);
}

/** A deleted event opens for its host only (the "Event Rejected" notice). */
function RemovedNotice({ event }: { event: EventView }) {
	return event.deleted ? (
		<View className="px-4 pt-4">
			<Text className="font-semibold text-foreground text-sm">
				This event has been deleted or rejected
			</Text>
			{event.remarks ? (
				<Text className="pt-1 text-muted text-sm">Reason: {event.remarks}</Text>
			) : null}
		</View>
	) : null;
}

function EventWhen({
	event,
	now,
	phase,
}: {
	event: EventView;
	now: number;
	phase: EventPhase;
}) {
	const went = event.canRegister ? event.counts.yes : 0;
	const place = eventPlace(event);
	return (
		<>
			<SectionTitle>When</SectionTitle>
			<View className="border-border border-t">
				{eventTimes(event).map(({ label, value }) => (
					<InfoRow key={label} label={label} value={value} />
				))}
				{place ? <InfoRow label="Where" value={place.label} /> : null}
				{phase === "upcoming" ? (
					<InfoRow
						label="Starts in"
						value={formatCountdown(event.startAt, now)}
					/>
				) : null}
				{phase === "ended" ? (
					<InfoRow
						label="Status"
						value={
							went > 0
								? `Over · ${plural(went, "player")} went`
								: "This event is over"
						}
					/>
				) : null}
			</View>
		</>
	);
}

export default function EventScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const userId = useUserId();
	const detail = useApi<EventDetail>(id ? paths.event(id) : null);
	const now = useNow();

	const { data } = detail;
	// Left the guild it is for: `detail.error` is empty while an old answer is
	// kept, and the page would still offer to join.
	const gone = isNotFound(detail.failure) ? detail.failure : null;
	if (!data || gone) {
		return (
			<View className="flex-1 bg-background">
				<StateView
					error={gone ?? detail.error}
					loading={detail.loading}
					onRetry={detail.refresh}
				/>
			</View>
		);
	}
	const { event } = data;
	const phase = eventPhase(event, now);
	// Answers are for a public event that is not over yet.
	const open = !(event.deleted || event.pending || phase === "ended");
	const perks = eventPerks(data);

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="pb-10"
			refreshControl={
				<Refresh onRefresh={detail.refresh} refreshing={detail.refreshing} />
			}
		>
			<EventHeader event={event} phase={phase} />
			<RemovedNotice event={event} />
			<EventWhen event={event} now={now} phase={phase} />

			{event.canRegister && open ? (
				<RsvpSection
					event={event}
					signedIn={Boolean(userId)}
					started={phase !== "upcoming"}
				/>
			) : null}

			<EventActions event={event} phase={phase} server={data.server} />

			{perks.length > 0 ? (
				<>
					<SectionTitle>During this event</SectionTitle>
					<View className="border-border border-t">
						{perks.map((perk) => (
							<Text
								className="border-border border-b px-4 py-3 text-foreground text-sm"
								key={perk.id}
							>
								{perk.text}
							</Text>
						))}
					</View>
				</>
			) : null}

			{event.descriptionHtml ? (
				<>
					<SectionTitle>About</SectionTitle>
					<View className="px-4">
						<ForumText
							className="text-foreground text-sm leading-5"
							html={event.descriptionHtml}
						/>
					</View>
				</>
			) : null}
		</ScrollView>
	);
}
