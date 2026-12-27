import type { MeBan } from "@hype/contracts/core";
import * as WebBrowser from "expo-web-browser";
import { Button } from "heroui-native/button";
import { Text, View } from "react-native";

import { siteUrl } from "@/lib/api";
import { banEnd } from "@/lib/ban";

/**
 * The ban that locks this account out (`Me.ban`): the reason, the end and the
 * way to the appeal. The API refuses everything else meanwhile, so without
 * this the app only shows old lists and errors.
 */
export function BanNotice({ ban }: { ban: MeBan }) {
	return (
		<View
			accessibilityRole="alert"
			className="mx-4 mt-4 gap-3 rounded-lg border border-border bg-surface p-3"
		>
			<View className="gap-1">
				<Text className="font-semibold text-foreground">
					Your account is banned
				</Text>
				<Text className="text-foreground text-sm">
					{ban.reason || "No reason was given."}
				</Text>
				<Text className="text-muted text-sm">
					{banEnd(ban)} · ID {ban.id}
				</Text>
				<Text className="text-muted text-sm">
					Trading, claims and posts are locked while it lasts. To appeal, open
					the ban page and sign in with Steam there.
				</Text>
			</View>
			<Button
				accessibilityHint="Opens the ban page of titan.tf"
				onPress={() => {
					WebBrowser.openBrowserAsync(siteUrl("/banned")).catch(
						() => undefined
					);
				}}
				size="sm"
			>
				<Button.Label>See the ban and appeal</Button.Label>
			</Button>
		</View>
	);
}
