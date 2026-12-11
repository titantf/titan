import type { EventDetail, RsvpResponse } from "@hype/contracts/events";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button, useToast } from "heroui-native";
import { useEffect, useState } from "react";
import { Image, Linking, Platform, ScrollView, Text, View } from "react-native";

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
import { useRsvp } from "@/hooks/use-rsvp";
import { assetUrl } from "@/lib/api";
import { connectUrlFor, RSVP_LABEL } from "@/lib/events";
import { formatCountdown, formatDateTime, htmlToText } from "@/lib/format";
import {
	cancelEventReminder,
	getEventReminder,
	scheduleEventReminder,
} from "@/lib/push";
import { reminderFailureCopy } from "@/lib/push-state";
import { paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

const REMINDER_MINUTES = 15;

function useReminder(event: { id: string; startAt: string; title: string }) {
	const { toast } = useToast();
	const [at, setAt] = useState<string | null>(null);
	const { id } = event;
	useEffect(() => {
		getEventReminder(id)
			.then((r) => setAt(r?.at ?? null))
			.catch(() => setAt(null));
	}, [id]);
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
				toast.show({ label: "Reminder removed" });
				return;
			}
			const result = await scheduleEventReminder(event, REMINDER_MINUTES);
			if (result.ok) {
				setAt(result.at.toISOString());
				toast.show({
					label: `We'll remind you at ${formatDateTime(result.at)}`,
					variant: "success",
				});
			} else {
				const copy = reminderFailureCopy(result.reason);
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
}: {
	event: EventView;
	signedIn: boolean;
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
				{event.myRsvp === "yes" || event.myRsvp === "maybe" ? (
					<Text className="text-muted pt-2 text-xs">
						You'll get a push 30 minutes before it starts.
					</Text>
				) : null}
			</View>
		</>
	);
}

function EventActions({
	ended,
	event,
	server,
	started,
}: {
	ended: boolean;
	event: EventView;
	server: EventDetail["server"];
	started: boolean;
}) {
	const reminder = useReminder(event);
	const connector = useConnect();
	const connect = connectUrlFor(event.serverIp);
	const live = server?.online ? ` · ${server.players}/${server.slots}` : "";
	return (
		<View className="gap-2 px-4 pt-5">
			{/* Local reminders need a phone: none on the web target. */}
			{started || Platform.OS === "web" ? null : (
				<Button
					accessibilityHint={`Schedules a notification on this device ${REMINDER_MINUTES} minutes before the start`}
					isDisabled={reminder.busy}
					onPress={() => {
						reminder.toggle().catch(() => undefined);
					}}
					variant="secondary"
				>
					<Button.Label>
						{reminder.at
							? `Reminder at ${formatDateTime(reminder.at)} · remove`
							: `Remind me ${REMINDER_MINUTES} min before`}
					</Button.Label>
				</Button>
			)}
			{connect && !ended ? (
				<Button
					accessibilityHint="Opens Steam and joins the event server, or shows the address to copy"
					onPress={() => {
						connector.connect(connect).catch(() => undefined);
					}}
				>
					<Button.Label>Join server{live}</Button.Label>
				</Button>
			) : null}
		</View>
	);
}

function EventHeader({ event }: { event: EventView }) {
	const banner = assetUrl(event.banner);
	return (
		<>
			<Stack.Screen options={{ title: event.title }} />
			{banner ? (
				<Image
					accessibilityIgnoresInvertColors
					className="bg-surface aspect-[16/7] w-full"
					resizeMode="cover"
					source={{ uri: banner }}
				/>
			) : null}
			<View className="gap-2 px-4 pt-4">
				<View className="flex-row flex-wrap items-center gap-2">
					{event.live ? <Pill inverted>Live now</Pill> : null}
					{event.pending ? <Pill>Pending review</Pill> : null}
					{event.tags.map((tag) => (
						<Pill key={tag}>{tag}</Pill>
					))}
				</View>
				<Text
					accessibilityRole="header"
					className="text-foreground text-2xl font-bold"
				>
					{event.title}
				</Text>
				{event.host ? (
					<View className="flex-row items-center gap-2">
						<Avatar size={20} uri={event.host.avatar} />
						<Text className="text-muted text-sm">
							Hosted by {event.host.name}
						</Text>
					</View>
				) : null}
			</View>
		</>
	);
}

export default function EventScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const userId = useUserId();
	const detail = useApi<EventDetail>(id ? paths.event(id) : null);

	const { data } = detail;
	if (!data) {
		return (
			<View className="bg-background flex-1">
				<StateView
					error={detail.error}
					loading={detail.loading}
					onRetry={detail.refresh}
				/>
			</View>
		);
	}
	const { event } = data;
	const started = new Date(event.startAt).getTime() <= Date.now();
	const ended = new Date(event.endsAt).getTime() < Date.now();

	return (
		<ScrollView
			className="bg-background flex-1"
			contentContainerClassName="pb-10"
			refreshControl={
				<Refresh onRefresh={detail.refresh} refreshing={detail.refreshing} />
			}
		>
			<EventHeader event={event} />

			<SectionTitle>When</SectionTitle>
			<View className="border-border border-t">
				<InfoRow label="Starts" value={formatDateTime(event.startAt)} />
				<InfoRow label="Ends" value={formatDateTime(event.endsAt)} />
				{started ? null : (
					<InfoRow label="Starts in" value={formatCountdown(event.startAt)} />
				)}
			</View>

			{event.canRegister && !ended ? (
				<RsvpSection event={event} signedIn={Boolean(userId)} />
			) : null}

			<EventActions
				ended={ended}
				event={event}
				server={data.server}
				started={started}
			/>

			{data.boosts.length > 0 ? (
				<>
					<SectionTitle>Boosts</SectionTitle>
					<View className="border-border border-t">
						{data.boosts.map((boost) => (
							<Text
								className="border-border text-foreground border-b px-4 py-3 text-sm"
								key={boost.id}
							>
								{boost.text}
							</Text>
						))}
					</View>
				</>
			) : null}

			{event.descriptionHtml ? (
				<>
					<SectionTitle>About</SectionTitle>
					<Text className="text-foreground px-4 text-sm leading-5">
						{htmlToText(event.descriptionHtml)}
					</Text>
				</>
			) : null}
		</ScrollView>
	);
}
