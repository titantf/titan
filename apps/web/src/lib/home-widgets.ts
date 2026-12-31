// The home page right panel's widgets (#927): which ones there are, the
// default set, and the player's order and hidden ones. Saved on the account
// like the sidebar (#849): the "home" surface of /api/me/nav-layout
// (@hype/contracts/nav-layout), one section, `widgets`. Pure, so the panel,
// the phone drawer and the tests share the rules.
//
// Rules: an id in the saved order has the visibility the player gave it; an
// id the saved order does not have yet (a widget added after the save) goes to
// its default spot with its default visibility. Every edit saves the full
// order, so a later default-hidden widget stays hidden for everyone. Ids this
// client does not know (a newer client's) are kept in the saved order but not
// shown. Reset is a save with no sections, so it keeps its time.
//
// Retired ids: "countdown" (the Season countdown card, merged into the
// Season card in #996) is no longer a widget. A save that still names it
// keeps the id as an unknown one: not shown, and nothing else moves.
// "boss" (the Boss fight card, merged into the Legend Hunt card in #1198) is
// rewritten when read (withoutBoss): a shown Boss fight becomes the Legend
// Hunt card in its spot, so the next save names "hunt" once and no "boss".
//
// The mini chat is a widget too (#1334), "chat", first by default: it sat
// above the widgets before. A save from before then gets it first (withChat),
// shown, where it always was. "quick", the Quick access card (#2049), sits
// right below the chat: a save from before it gets it there, shown, wherever
// the player put the chat (withQuick).
import type { NavLayout, NavLayoutSection } from "@hype/contracts/nav-layout";
import { mergeOrder, sectionOf } from "@hype/contracts/nav-layout-merge";

export const HOME_WIDGETS_SECTION = "widgets";

/**
 * The event cards, the top group of the default panel (#996): the Legend
 * Hunt (the hunt and its boss fight's live health bar, #1198), Secret Santa,
 * the season, the advent calendar and the week's community contract (#1407).
 * A new event card goes in this list, so
 * it lands in the top group.
 */
export const HOME_EVENT_WIDGETS = [
	"hunt",
	"santa",
	"season",
	"advent",
	"community",
] as const;

/** The mini chat (or its sign-in card), first by default (#1334). */
export const HOME_CHAT_WIDGET = "chat";

/** Quick access, right below the chat by default (#2049). */
export const HOME_QUICK_WIDGET = "quick";

export const HOME_WIDGET_IDS = [
	HOME_CHAT_WIDGET,
	HOME_QUICK_WIDGET,
	...HOME_EVENT_WIDGETS,
	"events",
	"servers",
	"mapweek",
	"supply",
	"tracked",
	"friends",
	"drops",
	"farm",
	"guild",
	"titles",
	"news",
	"renown",
] as const;

/**
 * Where a widget a save does not have yet goes in that save (mergeOrder puts
 * it after the widget before it here). This is the order saves were made in:
 * Secret Santa goes just before the season, and the legend hunt and the
 * advent calendar just after it, wherever the player moved the season. A new
 * event card goes after "advent" here too. The chat and Quick access are not
 * here: withChat and withQuick put them in every save that does not name them.
 */
const SAVED_SLOT_ORDER: readonly HomeWidgetId[] = [
	"santa",
	"season",
	"hunt",
	"advent",
	"community",
	"events",
	"servers",
	"mapweek",
	"supply",
	"tracked",
	"friends",
	"drops",
	"farm",
	"guild",
	"titles",
	"news",
	"renown",
];

export type HomeWidgetId = (typeof HOME_WIDGET_IDS)[number];

/** The names in the Customise list. */
export const HOME_WIDGET_TITLES: Record<HomeWidgetId, string> = {
	advent: "Advent Calendar",
	chat: "Chat",
	community: "Community contract",
	drops: "Recent drops",
	events: "Live and upcoming events",
	farm: "Farm",
	friends: "Friends playing",
	guild: "Guild",
	hunt: "Legend Hunt",
	mapweek: "Map of the week",
	news: "Updates",
	quick: "Quick access",
	renown: "Renown",
	santa: "Secret Santa",
	season: "Season",
	servers: "Servers now",
	supply: "Supply Store today",
	titles: "Title holders",
	tracked: "Tracked contracts",
};

/**
 * What a new player and a signed-out visitor see, in this order: every
 * widget (players hide what they don't want). A widget with nothing to say
 * (no Secret Santa round, no map of the week) draws nothing.
 */
export const DEFAULT_HOME_WIDGETS: readonly HomeWidgetId[] = HOME_WIDGET_IDS;

const DEFAULT_SHOWN = new Set<string>(DEFAULT_HOME_WIDGETS);
const KNOWN = new Set<string>(HOME_WIDGET_IDS);

export const isHomeWidget = (id: string): id is HomeWidgetId => KNOWN.has(id);

export interface ArrangedWidgets {
	/** Every widget in the player's order, hidden ones included. */
	all: HomeWidgetId[];
	hidden: HomeWidgetId[];
	/** The widgets that show, in order. */
	shown: HomeWidgetId[];
}

/**
 * The saved widgets section with the retired Boss fight card (#1198) folded
 * into the Legend Hunt card: a shown "boss" becomes "hunt" in its spot (the
 * saved "hunt" leaves its own, so the card shows once, shown); a hidden
 * "boss" just goes, and "hunt" keeps its own spot and visibility.
 */
export function withoutBoss(
	section: NavLayoutSection | undefined
): NavLayoutSection | undefined {
	if (!section?.order.includes("boss")) {
		return section;
	}
	const shown = !section.hidden.includes("boss");
	const order = shown
		? section.order
				.filter((id) => id !== "hunt")
				.map((id) => (id === "boss" ? "hunt" : id))
		: section.order.filter((id) => id !== "boss");
	const hidden = section.hidden.filter(
		(id) => id !== "boss" && !(shown && id === "hunt")
	);
	return { ...section, hidden, order: [...new Set(order)] };
}

/**
 * The saved widgets section with the chat first when the save is from before
 * the chat was a widget (#1334): it stays where it was, shown.
 */
export function withChat(
	section: NavLayoutSection | undefined
): NavLayoutSection | undefined {
	if (!section || section.order.includes(HOME_CHAT_WIDGET)) {
		return section;
	}
	return { ...section, order: [HOME_CHAT_WIDGET, ...section.order] };
}

/**
 * The saved widgets section with Quick access right below the chat when the
 * save is from before it was a widget (#2049). Runs after withChat.
 */
export function withQuick(
	section: NavLayoutSection | undefined
): NavLayoutSection | undefined {
	if (!section || section.order.includes(HOME_QUICK_WIDGET)) {
		return section;
	}
	const at = section.order.indexOf(HOME_CHAT_WIDGET) + 1;
	return {
		...section,
		order: [
			...section.order.slice(0, at),
			HOME_QUICK_WIDGET,
			...section.order.slice(at),
		],
	};
}

const widgetsSection = (layout: NavLayout | null) =>
	withQuick(withChat(withoutBoss(sectionOf(layout, HOME_WIDGETS_SECTION))));

/**
 * The saved order with every id in it, unknown ones kept in place; the
 * default order when the player never arranged the panel (or reset it).
 */
function fullOrder(layout: NavLayout | null): string[] {
	const section = widgetsSection(layout);
	return section
		? mergeOrder(SAVED_SLOT_ORDER, section.order)
		: [...HOME_WIDGET_IDS];
}

function hiddenSet(layout: NavLayout | null): Set<string> {
	const section = widgetsSection(layout);
	const saved = new Set(section?.order);
	const hidden = new Set(section?.hidden);
	return new Set(
		fullOrder(layout).filter((id) =>
			saved.has(id) ? hidden.has(id) : !DEFAULT_SHOWN.has(id)
		)
	);
}

/** The panel as the player arranged it (null: the default set). */
export function arrangeWidgets(layout: NavLayout | null): ArrangedWidgets {
	const all = fullOrder(layout).filter(isHomeWidget);
	const hide = hiddenSet(layout);
	return {
		all,
		hidden: all.filter((id) => hide.has(id)),
		shown: all.filter((id) => !hide.has(id)),
	};
}

/** The layout with the widgets section written out in full, stamped `now`. */
function save(
	layout: NavLayout | null,
	order: string[],
	hidden: Set<string>,
	now: Date
): NavLayout {
	const others = (layout?.sections ?? []).filter(
		(section) => section.id !== HOME_WIDGETS_SECTION
	);
	return {
		sections: [
			...others,
			{
				hidden: order.filter((id) => hidden.has(id)),
				id: HOME_WIDGETS_SECTION,
				order,
			},
		],
		updatedAt: now.toISOString(),
		version: 1,
	};
}

/** Shows or hides one widget. */
export function toggleWidget(
	layout: NavLayout | null,
	id: HomeWidgetId,
	now: Date
): NavLayout {
	const hidden = hiddenSet(layout);
	if (hidden.has(id)) {
		hidden.delete(id);
	} else {
		hidden.add(id);
	}
	return save(layout, fullOrder(layout), hidden, now);
}

/**
 * Moves `id` to `to`, an index in the widgets this client knows (the
 * Customise list); unchanged when it is already there or `to` is out of range.
 */
export function moveWidget(
	layout: NavLayout | null,
	id: HomeWidgetId,
	to: number,
	now: Date
): NavLayout | null {
	const known = arrangeWidgets(layout).all;
	const from = known.indexOf(id);
	const target = known[to];
	if (from < 0 || target === undefined || to === from) {
		return layout;
	}
	const order = fullOrder(layout).filter((x) => x !== id);
	const at = order.indexOf(target);
	order.splice(to < from ? at : at + 1, 0, id);
	return save(layout, order, hiddenSet(layout), now);
}

/** Back to the default set, as a save with its own time. */
export const resetWidgets = (now: Date): NavLayout => ({
	sections: [],
	updatedAt: now.toISOString(),
	version: 1,
});

/** Whether the panel shows the default set in the default order. */
export function isDefaultWidgets(layout: NavLayout | null): boolean {
	const { all, shown } = arrangeWidgets(layout);
	return (
		all.every((id, index) => id === HOME_WIDGET_IDS[index]) &&
		shown.length === DEFAULT_HOME_WIDGETS.length &&
		shown.every((id, index) => id === DEFAULT_HOME_WIDGETS[index])
	);
}

/** The newer of two saves (by `updatedAt`); null when neither is there. */
export function newerLayout(
	a: NavLayout | null | undefined,
	b: NavLayout | null | undefined
): NavLayout | null {
	if (!(a && b)) {
		return a ?? b ?? null;
	}
	return Date.parse(a.updatedAt) >= Date.parse(b.updatedAt) ? a : b;
}

/**
 * This page's own layout once its save `sent` came back as `stored`. The
 * server stamps a save with its own time, so an edit made meanwhile (`own` is
 * no longer `sent`) is set after that time: it is the later one, whatever the
 * clocks say. Without one, the stored copy takes over.
 */
export function afterSave(
	own: NavLayout | null,
	sent: NavLayout,
	stored: NavLayout
): NavLayout {
	// The same edit under a new time keeps its sections.
	if (!own || own.sections === sent.sections) {
		return stored;
	}
	const storedAt = Date.parse(stored.updatedAt);
	return Date.parse(own.updatedAt) > storedAt
		? own
		: { ...own, updatedAt: new Date(storedAt + 1).toISOString() };
}
