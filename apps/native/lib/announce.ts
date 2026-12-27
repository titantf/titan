import { AccessibilityInfo, Platform } from "react-native";

/**
 * Say `text` with VoiceOver. Android reads toasts and the offline strip by
 * itself (live regions); iOS has no live regions and stays silent.
 */
export function announceOnIos(text: string) {
	if (Platform.OS === "ios") {
		AccessibilityInfo.announceForAccessibility(text);
	}
}
