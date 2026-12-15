import type { OfferCounts } from "@hype/contracts/market";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Button, Spinner, useToast } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { AppearanceSection } from "@/components/appearance";
import { SteamSignInButton } from "@/components/steam-sign-in";
import {
	Avatar,
	LinkRow,
	Refresh,
	SectionTitle,
	Stat,
	StateView,
} from "@/components/ui";
import { UpdateNotice } from "@/components/update-notice";
import { useApi, usePullToRefresh } from "@/hooks/use-api";
import { useMe } from "@/hooks/use-me";
import { siteUrl } from "@/lib/api";
import { showAlert } from "@/lib/dialog";
import {
	formatCredits,
	formatCreditsFull,
	formatNumber,
	formatNumberFull,
} from "@/lib/format";
import { paths } from "@/lib/query-keys";
import { signOut } from "@/lib/sign-out";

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
		<View className="flex-1 justify-center gap-4 bg-background p-6">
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
		</View>
	);
}

export default function MeScreen() {
	const me = useMe();
	const { toast } = useToast();
	const counts = useApi<OfferCounts>(me.signedIn ? paths.tradeCounts : null);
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

	const confirmSignOut = () =>
		showAlert("Sign out", "This phone stops getting push notifications.", [
			{ style: "cancel", text: "Cancel" },
			{
				onPress: async () => {
					setSigningOut(true);
					try {
						await signOut();
					} catch (error) {
						toast.show({
							label:
								error instanceof Error ? error.message : "Could not sign out",
							variant: "danger",
						});
					} finally {
						setSigningOut(false);
					}
				},
				style: "destructive",
				text: "Sign out",
			},
		]);

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="pb-6"
			refreshControl={
				<Refresh onRefresh={pull.refresh} refreshing={pull.refreshing} />
			}
		>
			<UpdateNotice />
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
					<View className="flex-row gap-2 px-4">
						<Stat
							exact={formatCreditsFull(data.balances.credits)}
							label="Credits"
							value={formatCredits(data.balances.credits)}
						/>
						<Stat
							exact={formatNumberFull(data.balances.gems)}
							label="Gems"
							value={formatNumber(data.balances.gems)}
						/>
					</View>
					<View className="flex-row gap-2 px-4 pt-2">
						<Stat
							exact={formatNumberFull(data.balances.luckycoins)}
							label="Lucky coins"
							value={formatNumber(data.balances.luckycoins)}
						/>
						<Stat
							exact={formatNumberFull(data.balances.tokens)}
							label="Tokens"
							value={formatNumber(data.balances.tokens)}
						/>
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
			<View className="border-border border-t">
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
