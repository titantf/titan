import { Ionicons } from "@expo/vector-icons";
import { Button, Spinner, useThemeColor, useToast } from "heroui-native";
import { useState } from "react";

import { signInWithSteam } from "@/lib/auth-client";

const MESSAGES: Record<string, string> = {
	access_denied: "Sign-in cancelled.",
	code_challenge_required:
		"This version of the app can no longer sign in. Update it.",
	invalid_code: "The sign-in expired before it finished. Try again.",
	missing_code: "Steam sign-in did not finish. Try again.",
	steam_state_expired: "The sign-in link expired. Try again.",
	steam_state_mismatch: "Sign-in was started in another browser. Try again.",
	steam_verification_failed: "Steam could not verify the sign-in.",
};

export function SteamSignInButton() {
	const [pending, setPending] = useState(false);
	const { toast } = useToast();
	const accentForeground = useThemeColor("accent-foreground");

	const onPress = async () => {
		setPending(true);
		try {
			const result = await signInWithSteam();
			if (!result.ok && result.reason !== "cancelled") {
				toast.show({
					label: MESSAGES[result.reason] ?? `Sign-in failed (${result.reason})`,
					variant: "danger",
				});
			}
		} catch (error) {
			toast.show({
				label: error instanceof Error ? error.message : "Sign-in failed",
				variant: "danger",
			});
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
