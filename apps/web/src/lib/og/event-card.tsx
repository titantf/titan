/**
 * The event share card (#1059): a calendar page with the date, the event's
 * hours in UTC, its title and host left; its cover in the panel (the blue
 * slab and mark without one). A card is the same for everyone, so the
 * time is given in UTC, which the reader's own calendar converts.
 */
import type { EventDetail } from "@hype/contracts/events";
import { wholeDayNoon } from "@hype/contracts/utc-day";

import { apiGetPublic } from "@/lib/api";

import {
	Backdrop,
	body,
	type Drawable,
	Heading,
	muted,
	oneLine,
} from "./card-parts";
import { eventTitleStep } from "./detail-layout";
import { Frame, PAD, PanelMark } from "./frame";
import { picture } from "./images";
import { clampText, dayOf } from "./text";
import { COLORS, FONT, OG_REVALIDATE, OG_SIZE } from "./theme";

const EVENT_PANEL = 600;
const TEXT_WIDTH = 520;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
/** The calendar page's red strip, as on the event pages. */
const CALENDAR_RED = "#dc2626";
const ALT_TITLE = 90;

export interface EventCardModel {
	alt: string;
	/** The host's banner, null when there is none. */
	banner: string | null;
	/** "Saturday 21 December", or "21 December 2024" in another year. */
	date: string;
	day: string;
	/** Players going, null when the event takes no registrations. */
	going: number | null;
	host: string | null;
	/** "20:00 to 22:00 UTC" or "All day". */
	hours: string;
	month: string;
	title: string;
}

const utc = (options: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
const MONTH = utc({ month: "short" });
const DAY = utc({ day: "numeric" });
const TIME = utc({ hour: "2-digit", hourCycle: "h23", minute: "2-digit" });
const SHORT_DAY = utc({ day: "numeric", month: "short" });

/** "20:00 to 22:00 UTC", or "20:00 to 22 Dec, 02:00 UTC" past midnight. */
function hoursOf(start: Date, end: Date): string {
	if (!(end > start)) {
		return `${TIME.format(start)} UTC`;
	}
	const endDay =
		SHORT_DAY.format(end) === SHORT_DAY.format(start)
			? ""
			: `${SHORT_DAY.format(end)}, `;
	return `${TIME.format(start)} to ${endDay}${TIME.format(end)} UTC`;
}

/** The card model of an event as its page shows it. */
export function eventCard(
	{ event }: EventDetail,
	now = new Date()
): EventCardModel {
	const start = new Date(event.startAt);
	const end = new Date(event.endsAt);
	const hours = event.allDay ? "All day" : hoursOf(start, end);
	const onDay = event.allDay ? wholeDayNoon(start) : start;
	const date = dayOf(onDay, now);
	const host = event.host?.name ?? null;
	return {
		alt: `${clampText(event.title, ALT_TITLE)}, an event on titan.tf: ${date}, ${hours}${host ? `, hosted by ${host}` : ""}`,
		banner: event.banner || null,
		date,
		day: DAY.format(onDay),
		going: event.canRegister ? event.counts.yes : null,
		host,
		hours,
		month: MONTH.format(onDay).toUpperCase(),
		title: event.title,
	};
}

/** A public event (`/events/<id>`); a draft, hidden or deleted one shares as the site. */
export async function loadEvent(
	id: string | undefined
): Promise<EventCardModel | null> {
	if (!(id && OBJECT_ID_RE.test(id))) {
		return null;
	}
	const detail = await apiGetPublic<EventDetail>(
		`/api/events/${id}`,
		{},
		{ revalidate: OG_REVALIDATE }
	).catch(() => null);
	if (!detail?.event || detail.event.pending || detail.event.deleted) {
		return null;
	}
	return eventCard(detail);
}

function CalendarPage({ day, month }: { day: string; month: string }) {
	return (
		<div
			style={{
				backgroundColor: COLORS.foreground,
				borderRadius: 22,
				display: "flex",
				flexDirection: "column",
				height: 120,
				overflow: "hidden",
				width: 112,
			}}
		>
			<div
				style={{
					backgroundColor: CALENDAR_RED,
					color: "#ffffff",
					display: "flex",
					fontSize: 24,
					fontWeight: 700,
					height: 36,
					justifyContent: "center",
					letterSpacing: 2,
					paddingTop: 3,
				}}
			>
				{month}
			</div>
			<div
				style={{
					alignItems: "center",
					color: COLORS.background,
					display: "flex",
					flex: 1,
					fontFamily: FONT.display,
					fontSize: 56,
					fontWeight: 800,
					justifyContent: "center",
				}}
			>
				{day}
			</div>
		</div>
	);
}

export function EventCard({
	cover,
	model,
	text,
}: {
	cover: string | null;
	model: EventCardModel;
	text: Drawable;
}) {
	const title = text(model.title);
	const host = model.host ? text(model.host) : "";
	const footer = [
		host ? `Hosted by ${host}` : "",
		model.going ? `${model.going} going` : "",
	]
		.filter(Boolean)
		.join(" · ");
	return (
		<Frame
			kind="Event"
			panel={<Backdrop src={cover} width={EVENT_PANEL} />}
			panelContent={
				cover ? undefined : (
					<PanelMark height={280} top={175} width={EVENT_PANEL} />
				)
			}
			panelWidth={EVENT_PANEL}
		>
			<div style={{ ...body(150, TEXT_WIDTH), gap: 26 }}>
				<div style={{ alignItems: "center", display: "flex", gap: 24 }}>
					<CalendarPage day={model.day} month={model.month} />
					<div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
						<div
							style={{ ...oneLine, fontSize: 30, fontWeight: 700, width: 384 }}
						>
							{model.date}
						</div>
						<div style={muted(28)}>{model.hours}</div>
					</div>
				</div>
				{title ? (
					<Heading
						lineHeight={1.02}
						step={eventTitleStep(title, TEXT_WIDTH)}
						text={title}
						width={TEXT_WIDTH}
					/>
				) : null}
			</div>
			{footer ? (
				<div
					style={{
						...muted(28),
						...oneLine,
						bottom: 56,
						left: PAD,
						position: "absolute",
						width: TEXT_WIDTH,
					}}
				>
					{footer}
				</div>
			) : null}
		</Frame>
	);
}

/** Event banners fill the panel and are never enlarged more than 2.5 times. */
const COVER = {
	fit: "cover",
	format: "jpeg",
	height: OG_SIZE.height,
	maxUpscale: 2.5,
	width: EVENT_PANEL,
} as const;

export const drawEvent = async (model: EventCardModel, text: Drawable) => (
	<EventCard
		cover={await picture(model.banner, COVER)}
		model={model}
		text={text}
	/>
);
