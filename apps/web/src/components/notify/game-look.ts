/**
 * The look of TF2's own system panels (the main menu's notification tray and
 * the "You have found a new item!" window), for notices on the site. Warm
 * dark panel, tan text, the game's dull-tan buttons that turn rust on hover.
 * The same in light and dark: it is a picture of the game, not page chrome.
 * Fills only, no outlines.
 */

/** The panel: a warm dark brown, a little lighter at the top. */
export const GAME_PANEL =
	"bg-[linear-gradient(180deg,#3b342d_0%,#2a2521_55%,#24201d_100%)] text-[#ebe2ca] shadow-[0_10px_30px_-8px_rgb(0_0_0/0.55)]";

/** The small heading over a notice ("TRADING", "NEW ITEM"). */
export const GAME_KICKER =
	"font-display font-extrabold text-[11px] text-[#c7a46a] uppercase tracking-[0.08em]";

/** The title line. */
export const GAME_TITLE =
	"font-display font-extrabold text-[#ebe2ca] uppercase tracking-wide";

/** Body text. */
export const GAME_BODY = "text-[#cbbfa8]";

const BUTTON_BASE =
	"inline-flex h-8 items-center justify-center gap-1.5 rounded-[5px] px-3 font-display font-extrabold text-[#ebe2ca] text-[12px] uppercase tracking-wide outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#ebe2ca]/60 disabled:pointer-events-none disabled:opacity-50";

/** The game's button: dull tan, rust on hover and focus. */
export const GAME_BUTTON = `${BUTTON_BASE} bg-[#776b5f] hover:bg-[#9b5a33] focus-visible:bg-[#9b5a33]`;

/** The button that moves you on (OK, Next): already rust. */
export const GAME_BUTTON_MAIN = `${BUTTON_BASE} bg-[#9b5a33] hover:bg-[#b86a3a] focus-visible:bg-[#b86a3a]`;

/** Who a notice is from, by notification category (our wording). */
export const NOTICE_KICKER: Record<string, string> = {
	activity: "Activity",
	casino: "Casino",
	forum: "Forum",
	items: "New item",
	market: "Marketplace",
	store: "Store",
	support: "Support",
	system: "Titan",
	team: "Team",
	trading: "Trading",
};

export const noticeKicker = (category: string) =>
	NOTICE_KICKER[category] ?? "Titan";
