import type { SettingsResponse } from "@/components/core/types";

/**
 * Layout only: the settings a usual account loads, so Skullet measures the
 * General page's skeleton from them. Never shown.
 */
export const SAMPLE_SETTINGS: SettingsResponse = {
	birthday: { day: 14, editableUntil: null, lockedUntil: null, month: 6 },
	customization: {
		dark: 1,
		darkSidebar: false,
		fullWidth: false,
		intensity: 50,
		inverseNavbar: false,
		navbar: "default",
		theme: "default",
	},
	game: {},
	general: {
		bio: "Medic main since 2012. Trading hats on weekends.",
		contactEmail: "player@example.com",
		statusText: "Looking for a pocket soldier",
		timezone: "",
		timezoneAuto: true,
		username: "samplepyro",
	},
	identity: {
		avatar: "",
		joinedAt: "2016-04-02T12:00:00.000Z",
		legacyId: null,
		level: 24,
		name: "Sample Pyro",
		steam2: "STEAM_0:1:12345678",
		steam3: "[U:1:24691357]",
		steamId: "76561197984957085",
	},
	plus: {
		active: false,
		background: "",
		customTitle: "",
		customTitleColor: "",
		customUrl: "",
		nameColor: "",
		plusUntil: null,
		targetHudColor: "",
		trailColor: "",
		trailType: 0,
	},
	privacy: {
		privateInventory: false,
		privateProfile: false,
		tradeSecret: "",
		tradeUrl: "",
	},
	role: "user",
};
