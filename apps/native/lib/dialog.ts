import { Alert, Platform } from "react-native";
import type { AlertButton } from "@/lib/web-alert";
import { webAlert } from "@/lib/web-alert";

/**
 * `Alert.alert` that also works on the web target (browser confirm/alert).
 * Use it for every confirmation instead of `Alert.alert`.
 */
export function showAlert(
	title: string,
	message?: string,
	buttons?: AlertButton[]
): void {
	if (Platform.OS === "web") {
		webAlert(
			{
				// biome-ignore lint/suspicious/noAlert: the secondary web target uses the browser's dialogs (react-native-web has no Alert)
				alert: (text) => window.alert(text),
				// biome-ignore lint/suspicious/noAlert: see above
				confirm: (text) => window.confirm(text),
			},
			title,
			message,
			buttons
		);
		return;
	}
	Alert.alert(title, message, buttons);
}
