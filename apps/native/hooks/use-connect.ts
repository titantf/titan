import * as Clipboard from "expo-clipboard";
import { useToast } from "heroui-native/toast";
import { Linking } from "react-native";

import { announceOnIos } from "@/lib/announce";
import {
	CONNECT_FALLBACK_TITLE,
	connectAddress,
	connectFallbackMessage,
	tryConnect,
} from "@/lib/connect";
import { showAlert } from "@/lib/dialog";

/**
 * `connect(url)`: open Steam (steam://connect/…), or — without a Steam
 * handler, as on most phones — explain how to join and offer to copy the
 * address.
 */
export function useConnect() {
	const { toast } = useToast();
	const copy = (address: string) => {
		Clipboard.setStringAsync(address)
			.then(() => {
				const label = `Copied ${address}`;
				announceOnIos(label);
				toast.show({ label });
			})
			.catch(() => undefined);
	};
	const connect = async (url: string) => {
		const outcome = await tryConnect(url, {
			canOpen: (u) => Linking.canOpenURL(u),
			open: (u) => Linking.openURL(u),
		});
		if (outcome === "opened") {
			return;
		}
		const address = connectAddress(url);
		showAlert(CONNECT_FALLBACK_TITLE, connectFallbackMessage(address), [
			{ style: "cancel", text: "Close" },
			{ onPress: () => copy(address), text: "Copy address" },
		]);
	};
	return { connect, copy };
}
