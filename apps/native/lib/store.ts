// Store listing for the "update required" notice. Platform-free (bun-tested).

/** Android package / iOS bundle id (app.json). */
export const APP_PACKAGE = "tf.titan.hype";

/**
 * Where "Update" goes: the configured listing (EXPO_PUBLIC_*_STORE_URL), on
 * Android the Play page of the package by default; null when unknown (iOS
 * before the App Store listing exists, and the web target).
 */
export function storeUrlFor(
	os: string,
	env: { android?: string | null; ios?: string | null }
): string | null {
	if (os === "ios") {
		return env.ios || null;
	}
	if (os === "android") {
		return (
			env.android ||
			`https://play.google.com/store/apps/details?id=${APP_PACKAGE}`
		);
	}
	return null;
}
