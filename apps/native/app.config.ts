// Build-time Expo config on top of app.json. EAS_PROJECT_ID (from `eas init`,
// or the EAS project page) is injected into `extra.eas.projectId`: push
// tokens need it (lib/push.ts), also in local `expo run:*` builds. Build
// config reads process.env directly (like next.config.ts / wxt.config.ts).
import type { ConfigContext, ExpoConfig } from "expo/config";

/** URLs the bundle inlines (apps/native/.env.schema). */
const PUBLIC_URLS = ["EXPO_PUBLIC_SERVER_URL", "EXPO_PUBLIC_SITE_URL"] as const;

/**
 * EAS store/internal builds must name the API and site origins: apps/native/.env
 * is gitignored (never uploaded to EAS), and the schema's fallback for
 * EXPO_PUBLIC_SITE_URL is http://localhost:3001, so a build without them
 * would ship sign-in and item images pointing at localhost. Set them as EAS
 * environment variables (https for production).
 */
function checkReleaseUrls(profile: string | undefined): void {
	if (profile !== "production" && profile !== "preview") {
		return;
	}
	for (const name of PUBLIC_URLS) {
		const raw = process.env[name]?.trim();
		let url: URL | null = null;
		try {
			url = raw ? new URL(raw) : null;
		} catch {
			url = null;
		}
		if (!url) {
			throw new Error(
				`${name} must be set to an absolute URL for EAS "${profile}" builds (an EAS environment variable; apps/native/.env is not uploaded).`
			);
		}
		if (profile === "production" && url.protocol !== "https:") {
			throw new Error(
				`${name} must be https for EAS production builds (got ${url.origin}).`
			);
		}
	}
}

/**
 * Android takes an update only with a higher number: 1.2.3 is 10203. EAS store
 * builds count on their own (eas.json).
 */
function versionCode(version = "1.0.0"): number {
	const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
	return major * 10_000 + minor * 100 + patch;
}

export default ({ config }: ConfigContext): ExpoConfig => {
	checkReleaseUrls(process.env.EAS_BUILD_PROFILE);
	const projectId = process.env.EAS_PROJECT_ID?.trim();
	const extra = config.extra ?? {};
	return {
		...config,
		android: { ...config.android, versionCode: versionCode(config.version) },
		extra: projectId ? { ...extra, eas: { ...extra.eas, projectId } } : extra,
		name: config.name ?? "titan.tf",
		slug: config.slug ?? "hype",
	};
};
