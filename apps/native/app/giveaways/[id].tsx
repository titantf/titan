import type {
	GiveawayDetail,
	JoinGiveawayResult,
} from "@hype/contracts/casino";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native/button";
import { ScrollView, Text, View } from "react-native";

import { CurrencyAmount } from "@/components/currency-amount";
import {
	Avatar,
	InfoRow,
	ItemThumb,
	Pill,
	Refresh,
	SectionTitle,
	StateView,
} from "@/components/ui";
import { rollback, snapshot } from "@/hooks/optimistic";
import { useApi } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useLiveRefresh } from "@/hooks/use-live";
import { useUserId } from "@/hooks/use-me";
import { useNow } from "@/hooks/use-now";
import { isNotFound } from "@/lib/api";
import { keyedByOccurrence } from "@/lib/cache";
import { formatCountdown, formatDateTime, htmlToText } from "@/lib/format";
import { copyMarks, copyName } from "@/lib/item-copy";
import { keys, paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function useJoinGiveaway(cacheKeyId: string) {
	const queryClient = useQueryClient();
	return useApiMutation<
		string,
		JoinGiveawayResult,
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: () => [keys.giveaway(cacheKeyId), keys.giveaways()],
		onError: (_error, _id, saved) => rollback(queryClient, saved),
		onMutate: async () => {
			const saved = await snapshot(queryClient, [keys.giveaway(cacheKeyId)]);
			queryClient.setQueryData<GiveawayDetail>(
				keys.giveaway(cacheKeyId),
				(data) =>
					data
						? { ...data, entered: true, entryCount: data.entryCount + 1 }
						: data
			);
			return saved;
		},
		once: true,
		request: (id) => ({ method: "POST", path: paths.giveawayJoin(id) }),
		successMessage: (result) => {
			if (result.drawn) {
				return result.won
					? "You entered and won!"
					: "Entered. The giveaway was drawn.";
			}
			return "You're in! Good luck.";
		},
	});
}

/** Why there is no "Enter giveaway" button; null when there is one. */
function entryNote(g: GiveawayDetail, signedIn: boolean): string | null {
	if (!signedIn) {
		return "Sign in on the Me tab to enter";
	}
	if (g.isHost) {
		return "You are hosting this giveaway";
	}
	if (g.entered) {
		return "You're entered";
	}
	if (g.readOnly) {
		return "Only members of the guild can enter";
	}
	if (g.maxEntries > 0 && g.entryCount >= g.maxEntries) {
		return "This giveaway is full";
	}
	if (!g.canEnterAt) {
		return null;
	}
	return new Date(g.canEnterAt) < new Date(g.endsAt)
		? `You can enter after 24 hours in the guild, from ${formatDateTime(g.canEnterAt)}`
		: "You joined the guild too late for this one";
}

function GiveawayHead({ active, g }: { active: boolean; g: GiveawayDetail }) {
	return (
		<View className="gap-2 px-4 pt-5">
			<View className="flex-row gap-2">
				<Pill inverted={active}>{active ? "Active" : "Ended"}</Pill>
				{g.guild ? <Pill>Guild only</Pill> : null}
			</View>
			<Text className="font-bold text-foreground text-xl">{g.title}</Text>
			{g.host ? (
				<View className="flex-row items-center gap-2">
					<Avatar size={20} uri={g.host.avatar} />
					<Text className="flex-1 text-muted text-sm">
						Hosted by {g.host.name}
					</Text>
				</View>
			) : null}
		</View>
	);
}

export default function GiveawayScreen() {
	const now = useNow();
	const { id } = useLocalSearchParams<{ id: string }>();
	const userId = useUserId();
	const liveRefresh = useLiveRefresh(30_000);
	const detail = useApi<GiveawayDetail>(
		id ? paths.giveaway(id) : null,
		undefined,
		liveRefresh
	);
	const join = useJoinGiveaway(id ?? "");

	const g = detail.data;
	// Left the guild it is for: `detail.error` is empty while an old answer is
	// kept, and the page would still offer to join.
	const gone = isNotFound(detail.failure) ? detail.failure : null;
	if (!g || gone) {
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
	const active = g.status === "active";
	const cta = entryNote(g, userId !== null);

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="pb-10"
			refreshControl={
				<Refresh onRefresh={detail.refresh} refreshing={detail.refreshing} />
			}
		>
			<Stack.Screen options={{ title: `Giveaway #${g.number}` }} />
			<GiveawayHead active={active} g={g} />

			<View className="mt-4 border-border border-t">
				<InfoRow
					label="Worth"
					value={
						<CurrencyAmount
							amount={g.pot}
							className="text-foreground text-sm"
							currency="credits"
						/>
					}
				/>
				<InfoRow
					label="Entries"
					value={
						g.maxEntries > 0
							? `${g.entryCount} / ${g.maxEntries}`
							: String(g.entryCount)
					}
				/>
				<InfoRow
					label={active ? "Ends in" : "Ended"}
					value={
						active
							? formatCountdown(g.endsAt, now)
							: formatDateTime(g.endedAt ?? g.endsAt)
					}
				/>
				{g.winner ? <InfoRow label="Winner" value={g.winner.name} /> : null}
			</View>
			{!active && g.returnedToHost ? (
				<Text className="px-4 pt-4 text-muted text-sm">
					{g.fromPool
						? "There was no winner. The items went back to the prize pool of the guild."
						: "There was no winner. The items went back to the host's inventory."}
				</Text>
			) : null}

			{active ? (
				<View className="gap-2 px-4 pt-4">
					{cta ? (
						<Text className="text-center text-muted text-sm">{cta}</Text>
					) : (
						<Button
							accessibilityHint="Enters you into the draw for free"
							isDisabled={join.isPending}
							onPress={() => join.mutate(g.id)}
						>
							<Button.Label>Enter giveaway</Button.Label>
						</Button>
					)}
				</View>
			) : null}

			{g.messageHtml ? (
				<Text className="px-4 pt-4 text-foreground text-sm">
					{htmlToText(g.messageHtml)}
				</Text>
			) : null}

			<SectionTitle>Items · {g.items.length}</SectionTitle>
			<View className="border-border border-t">
				{keyedByOccurrence(g.items).map(({ item, key }) => (
					<View
						accessible
						className="flex-row items-center gap-3 border-border border-b px-4 py-2.5"
						key={key}
					>
						<ItemThumb item={item} size={40} />
						<View className="flex-1">
							<Text className="text-foreground text-sm">{copyName(item)}</Text>
							{[item.quality, ...copyMarks(item)].map((line) => (
								<Text className="text-muted text-xs" key={line}>
									{line}
								</Text>
							))}
						</View>
						{item.price > 0 ? (
							<CurrencyAmount amount={item.price} currency="credits" />
						) : null}
					</View>
				))}
			</View>
		</ScrollView>
	);
}
