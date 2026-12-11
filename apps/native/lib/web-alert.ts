// Alert.alert semantics on web. react-native-web's Alert.alert is a no-op, so
// confirm dialogs would never run their action there. Platform-free.

export interface AlertButton {
	onPress?: () => unknown;
	style?: "cancel" | "default" | "destructive";
	text?: string;
}

export interface BrowserDialogs {
	alert: (text: string) => void;
	confirm: (text: string) => boolean;
}

/**
 * Show an Alert.alert-style dialog with the browser's dialogs: with a cancel
 * button and an action, `confirm()` runs the first action on OK and the cancel
 * button's handler otherwise; an informational alert (no cancel button) uses
 * `alert()` and then runs its only button.
 */
export function webAlert(
	dialogs: BrowserDialogs,
	title: string,
	message?: string,
	buttons?: AlertButton[]
): void {
	const text = [title, message].filter(Boolean).join("\n\n");
	const list = buttons ?? [];
	const cancel = list.find((b) => b.style === "cancel");
	const action = list.find((b) => b.style !== "cancel");
	if (!cancel) {
		dialogs.alert(text);
		action?.onPress?.();
		return;
	}
	if (!action) {
		dialogs.alert(text);
		cancel.onPress?.();
		return;
	}
	if (dialogs.confirm(text)) {
		action.onPress?.();
	} else {
		cancel.onPress?.();
	}
}
