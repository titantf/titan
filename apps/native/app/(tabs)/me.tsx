import type { OfferCounts } from "@hype/contracts/market";
import { useQueryClient } from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Button } from "heroui-native/button";
import { Spinner } from "heroui-native/spinner";
import { useToast } from "heroui-native/toast";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { AppearanceSection } from "@/components/appearance";
import { BanNotice } from "@/components/ban-notice";
import { CurrencyIcon } from "@/components/currency-amount";
import { Stat } from "@/components/stat";
import { SteamSignInButton } from "@/components/steam-sign-in";
import {
	Avatar,
	LinkRow,
	Refresh,
	SectionTitle,
	StateView,
} from "@/components/ui";
import { UpdateNotice } from "@/components/update-notice";
import { useApi, usePullToRefresh } from "@/hooks/use-api";
import { useMe } from "@/hooks/use-me";
import { announceOnIos } from "@/lib/announce";
import { siteUrl } from "@/lib/api";
import { showAlert } from "@/lib/dialog";
import {
	formatCredits,
	formatCreditsFull,
	formatNumber,
	formatNumberFull,
} from "@/lib/format";
import { API_MUTATION_KEY } from "@/lib/mutations";
import { paths } from "@/lib/query-keys";
import { signOut } from "@/lib/sign-out";
import { signOutMessage } from "@/lib/sign-out-steps";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function LicensesRow() {
	return (
		<LinkRow
			icon="document-text-outline"
			label="Open-source licenses"
			onPress={() => router.push("/settings/licenses")}
		/>
	);
}

function SignedOut() {
	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="grow justify-center gap-4 p-6"
		>
			<Text
				accessibilityRole="header"
				className="font-bold text-3xl text-foreground tracking-tight"
			>
				titan.tf
			</Text>
			<Text className="text-muted">
				Sign in with your Steam account to trade, claim daily rewards, manage
				your inventory and get notified about offers and events.
			</Text>
			<SteamSignInButton />
			<View className="-mx-6">
				<AppearanceSection />
				<LicensesRow />
			</View>
		</ScrollView>
	);
}

export default function MeScreen() {
	const me = useMe();
	const { toast } = useToast();
	const queryClient = useQueryClient();
	const counts = useApi<OfferCounts>(
		me.signedIn ? paths.tradeCounts : null,
		undefined,
		{ subscribed: useIsFocused() }
	);
	const pull = usePullToRefresh(me.refresh, counts.refresh);
	const [signingOut, setSigningOut] = useState(false);

	if (me.sessionPending) {
		return (
			<View className="flex-1 items-center justify-center bg-background">
				<Spinner />
			</View>
		);
	}
	if (!me.signedIn) {
		return <SignedOut />;
	}
	const { data } = me;
	const incoming = counts.data?.received ?? 0;

	const confirmSignOut = () => {
		const waiting = queryClient.isMutating({
			mutationKey: API_MUTATION_KEY,
			predicate: ({ state }) => state.isPaused,
		});
		showAlert("Sign out", signOutMessage(waiting), [
			{ style: "cancel", text: "Cancel" },
			{
				onPress: async () => {
					setSigningOut(true);
					try {
						await signOut();
					} catch (error) {
						const label =
							error instanceof Error ? error.message : "Could not sign out";
						announceOnIos(label);
						toast.show({ label, variant: "danger" });
					} finally {
						setSigningOut(false);
					}
				},
				style: "destructive",
				text: "Sign out",
			},
		]);
	};

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="pb-6"
			refreshControl={
				<Refresh onRefresh={pull.refresh} refreshing={pull.refreshing} />
			}
		>
			<UpdateNotice />
			{data?.ban ? <BanNotice ban={data.ban} /> : null}
			{data ? (
				<>
					<View
						accessibilityLabel={`${data.profile?.name || data.user.name}, level ${data.level}${data.plus ? ", Titan+" : ""}`}
						accessible
						className="flex-row items-center gap-4 px-4 pt-6"
					>
						<Avatar size={56} uri={data.profile?.avatar || data.user.image} />
						<View className="flex-1">
							<Text
								className="font-bold text-foreground text-xl"
								numberOfLines={1}
							>
								{data.profile?.name || data.user.name}
							</Text>
							<Text className="text-muted text-sm">
								Level {data.level}
								{data.plus ? " · Titan+" : ""}
								{data.user.role === "user" ? "" : ` · ${data.user.role}`}
							</Text>
						</View>
					</View>
					<SectionTitle>Balances</SectionTitle>
					<View className="gap-2 px-4">
						<View className="flex-row gap-2">
							<Stat
								exact={formatCreditsFull(data.balances.credits)}
								icon={<CurrencyIcon currency="credits" size={18} />}
								label="Credits"
								value={formatCredits(data.balances.credits)}
							/>
							<Stat
								exact={formatNumberFull(data.balances.gems)}
								icon={<CurrencyIcon currency="gems" size={18} />}
								label="Gems"
								value={formatNumber(data.balances.gems)}
							/>
						</View>
						<View className="flex-row gap-2">
							<Stat
								exact={formatNumberFull(data.balances.luckycoins)}
								icon={<CurrencyIcon currency="luckycoins" size={18} />}
								label="Lucky coins"
								value={formatNumber(data.balances.luckycoins)}
							/>
							<Stat
								exact={formatNumberFull(data.balances.tickets)}
								icon={<CurrencyIcon currency="tickets" size={18} />}
								label="Tickets"
								value={formatNumber(data.balances.tickets)}
							/>
						</View>
					</View>
				</>
			) : (
				<StateView error={me.error} loading={me.loading} onRetry={me.refresh} />
			)}

			<SectionTitle>Trading</SectionTitle>
			<View className="border-border border-t">
				<LinkRow
					badge={incoming > 0 ? formatNumber(incoming) : undefined}
					icon="swap-horizontal-outline"
					label="Trade offers"
					onPress={() => router.push("/trades")}
				/>
				<LinkRow
					icon="cube-outline"
					label="Inventory"
					onPress={() => router.push("/inventory")}
				/>
				<LinkRow
					icon="pricetag-outline"
					label="My market listings"
					onPress={() => router.push("/market/mine")}
				/>
			</View>

			<SectionTitle>Play</SectionTitle>
			<View className="border-border border-t">
				<LinkRow
					icon="checkmark-done-outline"
					label="Dailies, quests & battle pass"
					onPress={() => router.push("/progress")}
				/>
				<LinkRow
					icon="calendar-outline"
					label="Events"
					onPress={() => router.push("/events")}
				/>
				<LinkRow
					icon="gift-outline"
					label="Giveaways"
					onPress={() => router.push("/giveaways")}
				/>
				<LinkRow
					icon="ticket-outline"
					label="Lottery"
					onPress={() => router.push("/lottery")}
				/>
				<LinkRow
					icon="trophy-outline"
					label="Leaderboards"
					onPress={() => router.push("/leaderboards")}
				/>
			</View>

			<SectionTitle>Account</SectionTitle>
			<View className="border-border border-t">
				<LinkRow
					badge={
						data?.unreadNotifications
							? formatNumber(data.unreadNotifications)
							: undefined
					}
					icon="notifications-outline"
					label="Notifications"
					onPress={() => router.push("/notifications")}
				/>
				<LinkRow
					icon="options-outline"
					label="Push notification settings"
					onPress={() => router.push("/settings/notifications")}
				/>
				<LinkRow
					external
					icon="globe-outline"
					label="Open titan.tf"
					onPress={() => {
						WebBrowser.openBrowserAsync(siteUrl("/")).catch(() => undefined);
					}}
				/>
			</View>
			<AppearanceSection />
			<View className="mt-4 border-border border-t">
				<LicensesRow />
			</View>
			<View className="p-4">
				<Button
					isDisabled={signingOut}
					onPress={confirmSignOut}
					variant="secondary"
				>
					<Button.Label>Sign out</Button.Label>
				</Button>
			</View>
		</ScrollView>
	);
}
