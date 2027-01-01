// The switch about the player's guild (#6337) on the Notifications screen. Off
// means no notification at all, in the inbox or on the phone.
import type {
	NotificationPreferences,
	UpdateNotificationPreferencesRequest,
} from "@hype/contracts/push";
import { View } from "react-native";

import { SectionTitle, ToggleRow } from "@/components/ui";

export function GuildSwitches({
	onChange,
	prefs,
}: {
	onChange: (patch: UpdateNotificationPreferencesRequest) => void;
	prefs: NotificationPreferences;
}) {
	return (
		<>
			<SectionTitle>Guild</SectionTitle>
			<View className="border-border border-t">
				<ToggleRow
					anchor="setting-guild-giveaways"
					description="When a member of your guild starts a giveaway for members only. Off: nothing in your inbox either."
					label="Guild giveaways"
					onChange={(value) => onChange({ guildGiveaways: value })}
					value={prefs.guildGiveaways}
				/>
			</View>
		</>
	);
}
