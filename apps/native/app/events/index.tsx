import type { EventItem, LiveAndSoon } from "@hype/contracts/events";
import { Pressable, SectionList, Text, View } from "react-native";

import { Pill, Refresh, SectionTitle, StateView } from "@/components/ui";
import { useApi, usePullToRefresh } from "@/hooks/use-api";
import { useLiveRefresh } from "@/hooks/use-live";
import { useNow } from "@/hooks/use-now";
import {
	eventPhase,
	eventWhen,
	mergeUpcoming,
	RSVP_LABEL,
	upcomingWindow,
} from "@/lib/events";
import { openScreen } from "@/lib/navigate";
import { paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function EventRow({ event }: { event: EventItem }) {
	const now = useNow();
	const when = eventWhen(event, now);
	return (
		<Pressable
			accessibilityHint="Opens the event"
			accessibilityLabel={`${event.title}${event.guild ? ", guild only" : ""}. ${when}. ${event.counts.yes} going${event.myRsvp ? `. You: ${RSVP_LABEL[event.myRsvp]}` : ""}`}
			accessibilityRole="button"
			className="flex-row items-center gap-3 border-border border-b px-4 py-3 active:opacity-60"
			onPress={() =>
				openScreen({ params: { id: event.id }, pathname: "/events/[id]" })
			}
		>
			<View className="flex-1 gap-0.5">
				<Text className="font-medium text-foreground text-sm" numberOfLines={1}>
					{event.title}
				</Text>
				<Text className="text-muted text-xs" numberOfLines={1}>
					{when}
				</Text>
				<Text className="text-muted text-xs">
					{event.guild ? "Guild only · " : ""}
					{event.counts.yes} going · {event.counts.maybe} maybe
				</Text>
			</View>
			{eventPhase(event, now) === "live" ? <Pill inverted>Live</Pill> : null}
			{event.myRsvp ? <Pill>{RSVP_LABEL[event.myRsvp]}</Pill> : null}
		</Pressable>
	);
}

export default function EventsScreen() {
	const now = useNow();
	// Changes once a day, not with every tick.
	const span = upcomingWindow(now, 30);
	const liveRefresh = useLiveRefresh(60_000);
	const current = useApi<LiveAndSoon>(paths.events, undefined, liveRefresh);
	const range = useApi<{ items: EventItem[] }>(paths.eventsRange, span);
	const pull = usePullToRefresh(current.refresh, range.refresh);

	// By the clock: the lists are as old as the last answer.
	const near = [...(current.data?.live ?? []), ...(current.data?.soon ?? [])];
	const live = near.filter((e) => eventPhase(e, now) === "live");
	const soon = near.filter((e) => eventPhase(e, now) === "upcoming");
	const upcoming = mergeUpcoming(near, range.data?.items ?? [], now);
	const sections = [
		{ data: live, title: "Live now" },
		{ data: soon, title: "Starting soon" },
		{ data: upcoming, title: "Next 30 days" },
	].filter((s) => s.data.length > 0);

	return (
		<SectionList
			className="flex-1 bg-background"
			keyExtractor={(item) => item.id}
			ListEmptyComponent={
				<StateView
					empty={{
						description: "Community events and raids are announced here.",
						icon: "calendar-outline",
						title: "No upcoming events",
					}}
					error={current.error ?? range.error}
					loading={current.loading || range.loading}
					onRetry={pull.refresh}
				/>
			}
			refreshControl={
				<Refresh onRefresh={pull.refresh} refreshing={pull.refreshing} />
			}
			renderItem={({ item }) => <EventRow event={item} />}
			renderSectionHeader={({ section }) => (
				<View className="bg-background">
					<SectionTitle>{section.title}</SectionTitle>
				</View>
			)}
			sections={sections}
			stickySectionHeadersEnabled={false}
		/>
	);
}
