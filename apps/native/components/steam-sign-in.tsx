import Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { Spinner } from "heroui-native/spinner";
import { useToast } from "heroui-native/toast";
import { useState } from "react";

import { announceOnIos } from "@/lib/announce";
import { signInWithSteam } from "@/lib/auth-client";
import { signInErrorText } from "@/lib/sign-in-error";

export function SteamSignInButton() {
	const [pending, setPending] = useState(false);
	const { toast } = useToast();
	const accentForeground = useThemeColor("accent-foreground");

	const onPress = async () => {
		setPending(true);
		try {
			const result = await signInWithSteam();
			if (!result.ok && result.reason !== "cancelled") {
				const label = signInErrorText(result.reason);
				announceOnIos(label);
				toast.show({ label, variant: "danger" });
			}
		} catch (error) {
			const label = error instanceof Error ? error.message : "Sign-in failed";
			announceOnIos(label);
			toast.show({ label, variant: "danger" });
		} finally {
			setPending(false);
		}
	};

	return (
		<Button
			accessibilityHint="Opens Steam in a secure browser window"
			accessibilityLabel="Sign in with Steam"
			isDisabled={pending}
			onPress={onPress}
		>
			{pending ? (
				<Spinner color={accentForeground} size="sm" />
			) : (
				<Ionicons color={accentForeground} name="logo-steam" size={18} />
			)}
			<Button.Label>Sign in with Steam</Button.Label>
		</Button>
	);
}
