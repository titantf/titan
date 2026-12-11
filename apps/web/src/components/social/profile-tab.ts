/** Tabs of /u/[steamId]; the active one lives in `?tab=` (linked from notifications). */
export const PROFILE_TABS = [
	"activity",
	"forum",
	"achievements",
	"statistics",
	"analysis",
	"sessions",
	"comments",
	"chat",
] as const;

export type ProfileTab = (typeof PROFILE_TABS)[number];

/** `?tab=` → a known tab (default: activity). */
export const parseProfileTab = (raw: unknown): ProfileTab =>
	PROFILE_TABS.includes(raw as ProfileTab) ? (raw as ProfileTab) : "activity";
