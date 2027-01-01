"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { DropRow, DropsPage } from "@hype/contracts/item-history";
import { giftTitle } from "@hype/contracts/item-origin";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { type ReactNode, useState } from "react";

import { DROPS_PATH } from "@/components/items/drops/drop-text";
import { WeeklyDropsLine } from "@/components/items/drops/weekly-drops-line";
import { ItemTile } from "@/components/items/item-tile";
import { ITEMS_KEY } from "@/components/items/query-keys";
import { RelativeTime } from "@/components/site/relative-time";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";
import { qualityTextColor } from "@/lib/name-color";
import { livePoll } from "@/lib/query-policy";

import {
	WidgetCard,
	WidgetEmpty,
	WidgetLink,
	WidgetLoading,
} from "../widget-card";
import { firstLoad, WidgetFailed } from "../widget-failed";

/** Rows the widget shows. */
const DROP_ROWS = 4;
/**
 * The feed is cached for a few seconds on the server; a minute is fresh here.
 * An open page asks again this often.
 */
const POLL_MS = 60_000;

type Scope = "everyone" | "mine";

/**
 * The newest rows of the drops feed (GET /api/items/drops, `DropsPage`).
 * Everyone: the feed's default view (notable rows, every gift among them),
 * as on /drops. Mine: `player=<my SteamID64>` and the lowest quality, so
 * every one of my drops and gifts counts, not only the notable ones. The
 * /drops page reads pages with an infinite query under ["items", "drops",
 * how, quality], so this plain read has a key of its own under ["items",
 * "drops", "widget"].
 */
export const recentDropsRead = (player: string | null) => ({
	queryFn: () =>
		api.get<DropsPage>(DROPS_PATH, {
			limit: DROP_ROWS,
			...(player ? { player, quality: ITEM_QUALITIES[0] } : {}),
		}),
	queryKey: [...ITEMS_KEY, "drops", "widget", player],
	refetchInterval: livePoll<DropsPage>(POLL_MS),
	retry: false,
	staleTime: POLL_MS,
});

/**
 * One drop: the item's tile, its name, who and when. A gift (#1061) says who
 * gave it ("Gift from Dana", "Giveaway prize", "Staff grant"). Hovering the
 * tile (or focusing the row, or a long press) opens the item preview card; a
 * click opens /drops.
 */
function DropLine({ row }: { row: DropRow }) {
	const { item, player } = row;
	const given = row.gift ? ` · ${giftTitle(row.gift)}` : "";
	return (
		<li>
			<Link
				className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-background/70"
				href="/drops"
			>
				<ItemTile
					beside="name"
					className="cursor-[inherit]"
					item={{ ...item, gift: row.gift, serial: row.serial }}
					size={36}
					tooltip={false}
				/>
				<span className="min-w-0 flex-1">
					<span
						className="block truncate font-semibold text-sm"
						style={{ color: qualityTextColor(item.quality) }}
					>
						{plainText(item.name)}
					</span>
					{/* The API masks a private player ("A private player"). */}
					<span className="block truncate text-muted-foreground text-xs">
						<span className={cn(player.private && "italic")}>
							{player.name}
						</span>
						{given} · <RelativeTime date={row.at} />
					</span>
				</span>
			</Link>
		</li>
	);
}

/** "Everyone / Mine": two segmented buttons. */
function ScopeSwitch({
	onChange,
	scope,
}: {
	onChange: (scope: Scope) => void;
	scope: Scope;
}) {
	const t = useT();
	const options: { label: string; value: Scope }[] = [
		{ label: t("Everyone"), value: "everyone" },
		{ label: t("Mine"), value: "mine" },
	];
	return (
		<div className="mb-2 inline-flex rounded-full bg-foreground/[0.06] p-0.5">
			{options.map((option) => (
				<button
					aria-pressed={scope === option.value}
					className={cn(
						"h-6 rounded-full px-3 font-semibold text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
						scope === option.value
							? "bg-background text-foreground shadow-sm"
							: "text-muted-foreground hover:text-foreground"
					)}
					key={option.value}
					onClick={() => onChange(option.value)}
					type="button"
				>
					{option.label}
				</button>
			))}
		</div>
	);
}

/**
 * Recent drops: the latest items players found by luck or play (drops,
 * unboxes, crafts and rewards) or were given (gifts, giveaway prizes and
 * staff grants), from the /drops feed. Signed in, a switch
 * shows only your own, with your weekly drops above them. Every row opens /drops.
 */
export function DropsWidget() {
	const t = useT();
	const { data: me } = useMe();
	const steamId = me?.user.steamId ?? null;
	const [scope, setScope] = useState<Scope>("everyone");
	const mine = scope === "mine" && steamId !== null;
	const drops = useQuery(recentDropsRead(mine ? steamId : null));
	const rows = (drops.data?.items ?? []).slice(0, DROP_ROWS);

	let body: ReactNode;
	if (firstLoad(drops)) {
		body = <WidgetLoading rows={DROP_ROWS} />;
	} else if (!drops.data) {
		body = (
			<WidgetFailed queries={[drops]}>
				{t("Could not load the drops.")}
			</WidgetFailed>
		);
	} else if (rows.length === 0) {
		body = (
			<WidgetEmpty>
				{mine ? t("You have no drops yet.") : t("No drops yet.")}
			</WidgetEmpty>
		);
	} else {
		body = (
			<ul>
				{rows.map((row) => (
					<DropLine key={row.id} row={row} />
				))}
			</ul>
		);
	}

	return (
		<WidgetCard
			action={<WidgetLink href="/drops">{t("All drops")}</WidgetLink>}
			title={t(HOME_WIDGET_TITLES.drops)}
		>
			{steamId ? (
				<ScopeSwitch onChange={setScope} scope={mine ? "mine" : "everyone"} />
			) : null}
			{mine ? <WeeklyDropsLine className="mb-2" /> : null}
			{body}
		</WidgetCard>
	);
}
