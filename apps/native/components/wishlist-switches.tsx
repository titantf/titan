// The two switches about the player's wishlist (#4987) on the Notifications
// screen. Off means no notification at all, in the inbox or on the phone.
import type {
	NotificationPreferences,
	UpdateNotificationPreferencesRequest,
} from "@hype/contracts/push";
import { View } from "react-native";

import { SectionTitle, ToggleRow } from "@/components/ui";

export function WishlistSwitches({
	onChange,
	prefs,
}: {
	onChange: (patch: UpdateNotificationPreferencesRequest) => void;
	prefs: NotificationPreferences;
}) {
	return (
		<>
			<SectionTitle>Wishlist</SectionTitle>
			<View className="border-border border-t">
				<ToggleRow
					anchor="setting-wishlist-sale"
					description="When an item on your wishlist goes on sale. Off: nothing in your inbox either."
					label="Wishlist sales"
					onChange={(value) => onChange({ wishlistSale: value })}
					value={prefs.wishlistSale}
				/>
				<ToggleRow
					anchor="setting-wishlist-back"
					description="When the shop sells an item on your wishlist again. Off: nothing in your inbox either."
					label="Back in the shop"
					onChange={(value) => onChange({ wishlistBack: value })}
					value={prefs.wishlistBack}
				/>
			</View>
		</>
	);
}
