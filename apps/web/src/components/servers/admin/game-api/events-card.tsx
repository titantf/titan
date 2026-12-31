"use client";

import { Badge } from "@hype/ui/components/badge";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";

import { useSearchText } from "@/components/admin/content/use-search-text";
import { useCursorList } from "@/components/market/use-cursor-list";
import { RelativeTime } from "@/components/site/relative-time";

import { ListLoadMore, ListState } from "../../list-state";
import { titleCase } from "../../utils";
import { PanelCard } from "../panel-card";
import { AnySelect } from "./any-select";
import {
	EVENT_STATUSES,
	eventAuditParams,
	playerUnread,
} from "./event-filters";
import { type EventView, eventInput, statusOf } from "./event-view";
import type { GameEventRow } from "./types";

const STATUS_OPTIONS = EVENT_STATUSES.map((s) => ({
	label: titleCase(s),
	value: s,
}));

/** The audit log of game events, newest first, with its filter bar. */
export function EventsCard({
	onView,
	view,
}: {
	onView: (patch: Partial<EventView>) => void;
	/** The page's filters, from the address. */
	view: EventView;
}) {
	const [type, setType] = useSearchText(view["type-q"], (next) =>
		onView({ "type-q": next })
	);
	const [steamId, setSteamId] = useSearchText(view.player, (player) =>
		onView({ player })
	);
	const unread = playerUnread(view.player);
	const input = eventInput(view);
	const filters = eventAuditParams(input);
	const { items, query: events } = useCursorList<GameEventRow>({
		params: { limit: 50, ...filters },
		path: "/api/game/v1/admin/events",
		queryKey: ["game", "admin", "events", filters],
	});
	return (
		<PanelCard
			contentClassName="px-0"
			header={
				<>
					<div className="flex flex-wrap items-center gap-2">
						<AnySelect
							anyLabel="Any status"
							className="w-32"
							label="Event status"
							onChange={(status) => onView({ status })}
							options={STATUS_OPTIONS}
							value={statusOf(view)}
						/>
						<Input
							aria-label="Event type"
							className="min-w-44 flex-1 sm:w-44 sm:flex-none"
							onChange={(e) => setType(e.target.value)}
							placeholder="Type, e.g. items.equip"
							value={type}
						/>
						<Input
							aria-describedby={unread ? "game-events-player-note" : undefined}
							aria-label="Player SteamID or profile link"
							className="w-full sm:w-72"
							onChange={(e) => setSteamId(e.target.value)}
							placeholder="SteamID (any format) or profile link"
							value={steamId}
						/>
						<div className="flex items-center gap-2 text-sm">
							<Switch
								checked={input.flagged}
								id="game-events-flagged"
								onCheckedChange={(on) => onView({ flagged: on ? "1" : "" })}
							/>
							<label htmlFor="game-events-flagged">Flagged only</label>
						</div>
					</div>
					{unread ? (
						<p
							className="text-sm text-warning"
							id="game-events-player-note"
							role="status"
						>
							This is not a full SteamID or a /profiles/ link, so you see the
							events of every player.
						</p>
					) : null}
				</>
			}
			headerClassName="space-y-3"
			title="Event audit"
		>
			<ListState
				emptyTitle="No events match"
				errorTitle="Couldn't load game events"
				inset
				isEmpty={items.length === 0}
				query={events}
				rowClassName="h-6"
				rows={8}
			>
				<EventsTable events={items} />
				<ListLoadMore query={events} />
			</ListState>
		</PanelCard>
	);
}

/**
 * Without room for every column, the player, the time and the event's id and
 * message stand under its type.
 */
function EventsTable({ events }: { events: readonly GameEventRow[] }) {
	return (
		<div className="@container">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className="pl-4">Type</TableHead>
						<TableHead className="hidden @3xl:table-cell">Player</TableHead>
						<TableHead className="hidden @3xl:table-cell">Event id</TableHead>
						<TableHead className="hidden @3xl:table-cell">Received</TableHead>
						<TableHead className="pr-4">Status</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{events.map((e) => (
						<TableRow key={e.id}>
							<TableCell className="wrap-anywhere w-full min-w-0 max-w-0 whitespace-normal pl-4 font-mono text-xs">
								{e.type}
								<span className="mt-0.5 flex flex-wrap gap-x-3 text-muted-foreground @3xl:hidden">
									{e.steamId ? <span>{e.steamId}</span> : null}
									<RelativeTime
										className="font-sans"
										date={e.receivedAt}
										withTitle
									/>
									<span>{e.eventId}</span>
									{e.message ? (
										<span className="font-sans">{e.message}</span>
									) : null}
								</span>
							</TableCell>
							<TableCell className="hidden font-mono text-xs @3xl:table-cell">
								{e.steamId ?? "-"}
							</TableCell>
							<TableCell
								className="hidden max-w-56 truncate font-mono text-xs @3xl:table-cell"
								title={e.message ?? undefined}
							>
								{e.eventId}
							</TableCell>
							<TableCell className="hidden text-muted-foreground text-xs @3xl:table-cell">
								<RelativeTime date={e.receivedAt} />
							</TableCell>
							<TableCell className="pr-4 text-xs">
								<span className="flex flex-wrap gap-1">
									<Badge
										variant={
											e.status === "applied" ? "secondary" : "destructive"
										}
									>
										{e.code ?? titleCase(e.status)}
									</Badge>
									{e.clamped ? <Badge variant="outline">Clamped</Badge> : null}
									{e.gapSkipped ? <Badge variant="outline">Gap</Badge> : null}
								</span>
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}
