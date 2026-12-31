"use client";

import type { AdBooking, AdFigure } from "@hype/contracts/ad-earnings";
import { Button } from "@hype/ui/components/button";
import { MegaphoneIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { Num } from "@/components/core/num";
import { formatMoney } from "@/lib/format";
import { formatUtcDate, formatViewerDateTime } from "@/lib/utc";

import { StatusPill } from "../kit/status-pill";
import { EmptyState } from "../kit/surface";
import { Section } from "../shared";
import { SPONSOR_STATES } from "../sponsor-lines/states";
import { SOURCE_LABELS } from "./totals";

const PAGE = 20;

function Count({ label, value }: { label: string; value: number | null }) {
	return (
		<div>
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="tabular-nums">
				{value === null ? (
					<span className="text-muted-foreground">None recorded</span>
				) : (
					<Num value={value} />
				)}
			</dd>
		</div>
	);
}

/** The sponsor lines of the period, with the price as staff wrote it. */
export function Bookings({ bookings }: { bookings: readonly AdBooking[] }) {
	return (
		<ul className="grid gap-2">
			{bookings.map((booking) => {
				const { label, tone } = SPONSOR_STATES[booking.state];
				return (
					<li className="grid gap-3 rounded-2xl bg-card p-4" key={booking.id}>
						<div className="flex flex-wrap items-center gap-2">
							<h3 className="font-medium text-sm">{booking.sponsor}</h3>
							<StatusPill tone={tone}>{label}</StatusPill>
						</div>
						<div className="space-y-1 break-words text-muted-foreground text-xs">
							<p>
								{formatViewerDateTime(booking.startsAt)} to{" "}
								{formatViewerDateTime(booking.endsAt)}
							</p>
							<p>Agreed price: {booking.price}</p>
						</div>
						<dl className="grid grid-cols-3 gap-2 text-sm">
							<Count label="Shown in game" value={booking.shown.game} />
							<Count label="Shown on the site" value={booking.shown.site} />
							<Count label="Opened on the site" value={booking.siteOpened} />
						</dl>
					</li>
				);
			})}
		</ul>
	);
}

function FigureNumbers({ figure }: { figure: AdFigure }) {
	return (
		<p className="flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums">
			<span>
				{figure.cents === null
					? "Earned not known"
					: `Earned ${formatMoney(figure.cents / 100, figure.currency)}`}
			</span>
			{figure.shown === null ? null : (
				<span>
					Shown <Num value={figure.shown} />
				</span>
			)}
			{figure.opened === null ? null : (
				<span>
					Opened <Num value={figure.opened} />
				</span>
			)}
		</p>
	);
}

interface FiguresProps {
	busy: boolean;
	figures: readonly AdFigure[];
	onEdit: (figure: AdFigure) => void;
	onRemove: (id: string) => void;
	placeName: (place: string) => string;
}

function Figures({ busy, figures, onEdit, onRemove, placeName }: FiguresProps) {
	const [limit, setLimit] = useState(PAGE);
	const left = figures.length - limit;
	return (
		<div className="space-y-3">
			<ul className="grid gap-2">
				{figures.slice(0, limit).map((figure) => {
					const day = formatUtcDate(figure.day);
					return (
						<li
							className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card p-4"
							key={figure.id}
						>
							<div className="min-w-0 space-y-1">
								<h3 className="break-words font-medium text-sm">
									{figure.payer}, {day}
								</h3>
								<p className="break-words text-muted-foreground text-xs">
									{SOURCE_LABELS[figure.source]}, {placeName(figure.place)}
								</p>
								<FigureNumbers figure={figure} />
							</div>
							<div className="flex gap-2">
								<Button
									aria-label={`Edit ${figure.payer}, ${day}`}
									className="h-10 px-4"
									onClick={() => onEdit(figure)}
									variant="secondary"
								>
									Edit
								</Button>
								<ConfirmButton
									busy={busy}
									className="h-10 px-4"
									confirmLabel="Remove"
									description="The day then reads as not known. The staff log keeps the numbers."
									destructive
									label={`Remove ${figure.payer}, ${day}`}
									onConfirm={() => onRemove(figure.id)}
									title={`Remove the figure of ${figure.payer} for ${day}?`}
									variant="ghost"
								>
									Remove
								</ConfirmButton>
							</div>
						</li>
					);
				})}
			</ul>
			{left > 0 ? (
				<div className="flex justify-center">
					<Button
						className="h-10 px-4"
						onClick={() => setLimit(limit + PAGE)}
						variant="secondary"
					>
						Show more ({left} left)
					</Button>
				</div>
			) : null}
		</div>
	);
}

/** What staff typed in from reports, newest day first, and the way to add. */
export function FigureSection({
	onAdd,
	...props
}: FiguresProps & { onAdd: () => void }) {
	return (
		<Section
			actions={
				<Button className="h-10 px-4" onClick={onAdd}>
					<PlusIcon /> Add a figure
				</Button>
			}
			description="Typed in by staff, one day at a time. An ad network's numbers are only in its own report."
			title="Figures from reports"
		>
			{props.figures.length > 0 ? (
				<Figures {...props} />
			) : (
				<EmptyState icon={MegaphoneIcon} title="No figures for this choice" />
			)}
		</Section>
	);
}
