import type { PushTokenDto } from "@hype/contracts/push";
import { Button } from "heroui-native/button";
import { Text, View } from "react-native";

import { useNow } from "@/hooks/use-now";
import { timeAgo } from "@/lib/format";

/** One phone that gets pushes, with its Remove button. */
export function PushDeviceRow({
	device,
	onRemove,
}: {
	device: PushTokenDto;
	onRemove: () => void;
}) {
	const now = useNow();
	return (
		<View className="flex-row items-center gap-3 border-border border-b px-4 py-3">
			<View className="flex-1">
				<Text className="text-foreground text-sm">
					{device.deviceName ||
						(device.platform === "ios" ? "iPhone / iPad" : "Android")}
				</Text>
				<Text className="text-muted text-xs">
					{device.platform === "ios" ? "iOS" : "Android"} · active{" "}
					{timeAgo(device.lastUsedAt, now)}
				</Text>
			</View>
			<Button
				accessibilityLabel={`Stop push on ${device.deviceName || device.platform}`}
				onPress={onRemove}
				size="sm"
				variant="ghost"
			>
				<Button.Label>Remove</Button.Label>
			</Button>
		</View>
	);
}
