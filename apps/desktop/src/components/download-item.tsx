// One download (a Titan pack or an extra) as a picture card, a list row or a
// compact tile. Looks only: pack-row.tsx and extras-section.tsx fill it in.

import { Button } from "@hype/ui/components/button";
import { Progress } from "@hype/ui/components/progress";
import { CheckIcon } from "lucide-react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { type Art, pictureCount } from "../lib/pack-art";
import type { PackState, Team } from "../lib/pack-look";
import type { ViewMode } from "../lib/view-mode";
import { Picture } from "./picture";

export type ButtonLook = "brand" | "danger" | "ghost" | "soft";

/** The page's round button. With `iconOnly`, `label` is its tooltip too. */
export function DlButton({
	big,
	disabled,
	icon,
	iconOnly,
	label,
	look = "soft",
	name,
	onClick,
}: {
	big?: boolean;
	disabled?: boolean;
	icon: ReactNode;
	iconOnly?: boolean;
	label: string;
	look?: ButtonLook;
	/** What a screen reader hears, when the label alone is not enough. */
	name?: string;
	onClick: (event: MouseEvent<HTMLElement>) => void;
}) {
	return (
		<Button
			aria-label={name ?? (iconOnly ? label : undefined)}
			className="dl-btn"
			data-big={big ? "" : undefined}
			data-icon-only={iconOnly ? "" : undefined}
			data-look={look}
			disabled={disabled}
			onClick={onClick}
			title={iconOnly ? label : undefined}
			variant="ghost"
		>
			{icon}
			{!iconOnly && label}
		</Button>
	);
}

export function StateChip({ state }: { state: PackState }) {
	if (!state.label) {
		return null;
	}
	const percent =
		state.kind === "running" && state.percent !== null
			? ` ${state.percent}%`
			: "";
	return (
		<span className="dl-chip" data-kind={state.kind}>
			{state.kind === "installed" ? <CheckIcon aria-hidden="true" /> : null}
			{state.label}
			{percent}
		</span>
	);
}

export function StateBar({ name, state }: { name: string; state: PackState }) {
	return state.kind === "running" || state.kind === "waiting" ? (
		<Progress
			aria-label={`${name}: ${state.label}`}
			className="dl-bar"
			value={state.percent}
		/>
	) : null;
}

const IDLE: PackState = { kind: "none", label: "", percent: null };

export interface DownloadItemProps {
	action: ReactNode;
	art: Art | null;
	/** The Titan section's two wide cards, with their description. */
	big?: boolean;
	className?: string;
	description: string;
	/** Why its update waits. */
	hint?: string | null;
	/** Drawn for a pack without pictures of its own. */
	icon?: ReactNode;
	meta: string;
	name: string;
	/** Why the last run failed. */
	note?: string | null;
	onContextMenu?: (event: MouseEvent) => void;
	onKeyDown?: (event: KeyboardEvent) => void;
	onOpen: () => void;
	state?: PackState;
	team: Team;
	view: ViewMode;
}

const SHAPE: Record<ViewMode, string> = {
	compact: "dl-tile",
	grid: "dl-card",
	list: "dl-row",
};

export function Logo({ art, icon }: Pick<DownloadItemProps, "art" | "icon">) {
	return art ? (
		<Picture alt="" className="dl-logo" size={[256, 256]} src={art.logo} />
	) : (
		<span className="dl-logo [&_svg]:size-full">{icon}</span>
	);
}

function Parts(props: DownloadItemProps) {
	const { action, art, big, description, hint, icon, meta, name, note, view } =
		props;
	const state = props.state ?? IDLE;
	const pictures = pictureCount(art);
	const image = art ? (
		<Picture alt="" loading="lazy" src={art.cover} />
	) : (
		<span aria-hidden="true" className="dl-blank [&_svg]:size-full">
			{icon}
		</span>
	);
	const fit = art?.fit ? "" : undefined;
	const said = note ?? hint;
	const remark = said ? (
		<p className="dl-note" data-hint={note ? undefined : ""}>
			{said}
		</p>
	) : null;
	const bar = <StateBar name={name} state={state} />;
	if (view === "compact") {
		return (
			<>
				<Logo art={art} icon={icon} />
				<div className="dl-txt">
					<h3 className="dl-name" title={name}>
						{name}
					</h3>
					{remark ?? <p className="dl-meta">{meta}</p>}
				</div>
				<div className="dl-tact">{action}</div>
				{bar}
			</>
		);
	}
	if (view === "list") {
		return (
			<>
				<div className="dl-thumb" data-fit={fit}>
					{image}
					{bar}
				</div>
				<Logo art={art} icon={icon} />
				<div className="dl-txt">
					<h3 className="dl-name">{name}</h3>
					<p className="dl-meta">{meta}</p>
					{remark ?? <p className="dl-desc">{description}</p>}
				</div>
				<p className="dl-meta">{meta}</p>
				<div>
					<StateChip state={state} />
				</div>
				{action}
			</>
		);
	}
	return (
		<>
			<div className="dl-cover" data-fit={fit}>
				{image}
				<div className="dl-scrim" />
				<StateChip state={state} />
				{pictures > 0 ? (
					<span className="dl-count">{pictures} pictures</span>
				) : null}
				{bar}
			</div>
			<div className="dl-body">
				<Logo art={art} icon={icon} />
				<div className="dl-txt">
					<h3 className="dl-name">{name}</h3>
					<p className="dl-meta">{meta}</p>
					{big ? <p className="dl-desc">{description}</p> : null}
					{remark}
				</div>
				{action}
			</div>
		</>
	);
}

export function DownloadItem(props: DownloadItemProps) {
	const { big, className, name, onContextMenu, onKeyDown, onOpen, team, view } =
		props;
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: only adds the right-click menu; every action is also a button on the item or its page
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: same
		<div
			className={`dl-item ${SHAPE[view]} ${className ?? ""}`}
			data-big={big ? "" : undefined}
			data-team={team}
			data-view={view}
			onContextMenu={onContextMenu}
			onKeyDown={onKeyDown}
		>
			<button
				aria-label={`${name}: details`}
				className="dl-open"
				onClick={onOpen}
				type="button"
			/>
			<Parts {...props} />
		</div>
	);
}
