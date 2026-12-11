"use client";

import type {
	FlairItem,
	FlairKind,
	FlairLoadout,
} from "@hype/contracts/flair-catalog";
import {
	FLAIR_KIND_PLURAL,
	FLAIR_KINDS,
	flairOfKind,
	flairSourceShort,
} from "@hype/contracts/flair-catalog";
import { qualityColor } from "@hype/contracts/items";
import { Avatar } from "@hype/ui/components/avatar";
import type { ReactNode } from "react";
import { useState } from "react";

import {
	AuthorAvatar as ChatAvatar,
	AuthorName as ChatName,
	LevelPill,
} from "@/components/chat/author";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { UserChip } from "@/components/core/user-chip";
import { FlairSettingsView } from "@/components/flair/flair-settings";
import { PlayerAvatar } from "@/components/flair/player-avatar";
import { PlayerName } from "@/components/flair/player-name";
import { ProfileBanner } from "@/components/flair/profile-banner";
import { AuthorChip } from "@/components/forum/author-chip";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import {
	AuthorAvatar,
	AuthorLine,
	RoleBadge,
} from "@/components/social/author";
import { PlayerCell } from "@/components/stats/player-cell";
import { useLook } from "@/hooks/use-look";
import type { Sample } from "./flair-preview-samples";
import {
	asAuthor,
	asChat,
	asForum,
	asRef,
	asUser,
	CHAT_LINES,
	PLAYERS,
	pick,
	SAMPLE_OWNED,
	SELF,
	steam,
} from "./flair-preview-samples";

/* -------------------------------- parts ---------------------------------- */

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="space-y-3">
			<h2 className="text-lg font-semibold tracking-tight">{title}</h2>
			{children}
		</section>
	);
}

function SampleAvatar({
	name,
	className,
}: {
	name: string;
	className: string;
}) {
	return (
		<Avatar className={className}>
			<ClassAvatarFallback seed={name} />
		</Avatar>
	);
}

const WORN_CLASSES = [
	"soldier",
	"medic",
	"pyro",
	"scout",
	"demoman",
	"heavy",
] as const;

/**
 * Stand-in for an in-game look avatar: a figure on a see-through square, so
 * a backdrop shows behind it. `slot` numbers the stand-ins of one row (the
 * screenshot script swaps real renders in by this number).
 */
function WornStandIn({ className, slot }: { className: string; slot: number }) {
	return (
		<Avatar className={className} data-worn-standin={slot}>
			<svg
				aria-hidden="true"
				className="block size-full rounded-full text-white"
				focusable="false"
			>
				<use
					href={`/avatars/class/${WORN_CLASSES[slot % WORN_CLASSES.length]}.svg#s`}
				/>
			</svg>
		</Avatar>
	);
}

/** One catalogue item worn by a sample player. */
function ItemCard({ item, owner }: { item: FlairItem; owner: Sample }) {
	const loadout: FlairLoadout = { [item.kind]: item.id };
	let body: ReactNode;
	if (item.kind === "banner" || item.kind === "effect") {
		body = (
			<ProfileBanner
				className="h-20 rounded-lg md:h-24"
				flair={loadout}
				steamId={owner.steamId}
			/>
		);
	} else {
		body = (
			<div className="flex min-w-0 items-center gap-3 pt-4 pb-1">
				<PlayerAvatar context="profile" flair={loadout} steamId={owner.steamId}>
					{item.kind === "backdrop" ? (
						<WornStandIn className="size-12" slot={0} />
					) : (
						<SampleAvatar className="size-12" name={owner.name} />
					)}
				</PlayerAvatar>
				<PlayerName
					className="min-w-0 truncate font-semibold"
					flair={loadout}
					nameColor={owner.nameColor}
					steamId={owner.steamId}
				>
					{owner.name}
				</PlayerName>
			</div>
		);
	}
	return (
		<li className="bg-card min-w-0 space-y-2 rounded-xl border p-3">
			{body}
			<div className="flex items-center gap-1.5 text-xs">
				<span
					aria-hidden
					className="size-2 shrink-0 rounded-full"
					style={{ background: qualityColor(item.quality) }}
				/>
				<span className="truncate font-medium">{item.name}</span>
				<span className="text-muted-foreground ml-auto shrink-0">
					{flairSourceShort(item.source)}
					{item.animated ? " · moves" : ""}
				</span>
			</div>
		</li>
	);
}

function Catalogue() {
	return (
		<div className="space-y-6">
			{FLAIR_KINDS.map((kind: FlairKind) => (
				<div className="space-y-2" key={kind}>
					<h3 className="text-muted-foreground text-sm font-medium">
						{FLAIR_KIND_PLURAL[kind]}
					</h3>
					<ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
						{flairOfKind(kind).map((item, i) => (
							<ItemCard item={item} key={item.id} owner={pick(i)} />
						))}
					</ul>
				</div>
			))}
		</div>
	);
}

function ListRows() {
	return (
		<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
			<div className="bg-card overflow-hidden rounded-xl border">
				<p className="border-b px-3 py-2 text-sm font-medium">Leaderboard</p>
				<table className="w-full text-sm">
					<tbody>
						{PLAYERS.map((p, i) => (
							<tr
								className="hover:bg-muted border-b last:border-0"
								key={p.steamId}
							>
								<td className="text-muted-foreground w-10 px-3 py-2 text-right font-mono text-xs tabular-nums">
									{i + 1}
								</td>
								<td className="max-w-0 py-2 pr-3">
									<PlayerCell player={asRef(p)} />
								</td>
								<td className="w-20 px-3 py-2 text-right font-mono tabular-nums">
									{(9800 - i * 1234).toLocaleString("en-US")}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			<div className="bg-card overflow-hidden rounded-xl border">
				<p className="border-b px-3 py-2 text-sm font-medium">Chat</p>
				<ul className="divide-y">
					{PLAYERS.map((p, i) => {
						const author = asChat(p, 12 + i * 9);
						return (
							<li className="flex gap-2 px-3 py-2 text-sm" key={p.steamId}>
								<ChatAvatar author={author} size="sm" />
								<div className="min-w-0">
									<div className="flex min-w-0 items-center gap-1.5">
										<ChatName author={author} className="truncate" />
										<LevelPill author={author} />
									</div>
									<p className="text-muted-foreground">
										{CHAT_LINES[i % CHAT_LINES.length]}
									</p>
								</div>
							</li>
						);
					})}
				</ul>
			</div>
			<div className="bg-card overflow-hidden rounded-xl border">
				<p className="border-b px-3 py-2 text-sm font-medium">Forum</p>
				<ul className="divide-y">
					{PLAYERS.map((p, i) => (
						<li className="space-y-1 px-3 py-2.5" key={p.steamId}>
							<p className="truncate text-sm font-medium">
								{
									[
										"Map feedback thread",
										"Event schedule for December",
										"Trading tips for new players",
										"Bug: scoreboard flickers",
										"Show your loadout",
										"Server rules update",
									][i]
								}
							</p>
							<AuthorChip author={asForum(p)} size={i % 2 ? "sm" : "md"} />
						</li>
					))}
				</ul>
			</div>
			<div className="space-y-4">
				<div className="bg-card rounded-xl border p-3">
					<p className="mb-3 text-sm font-medium">Who is online</p>
					<div className="flex flex-wrap gap-x-4 gap-y-3">
						{PLAYERS.map((p, i) => (
							<UserChip key={p.steamId} showLevel user={asUser(p, 5 + i * 7)} />
						))}
					</div>
				</div>
				<div className="bg-card overflow-hidden rounded-xl border">
					<p className="border-b px-3 py-2 text-sm font-medium">Feed</p>
					<ul className="divide-y">
						{PLAYERS.slice(0, 4).map((p, i) => {
							const author = asAuthor(p, 20 + i * 15);
							return (
								<li className="flex gap-3 px-3 py-2.5" key={p.steamId}>
									<AuthorAvatar author={author} />
									<div className="min-w-0 space-y-0.5">
										<AuthorLine author={author} />
										<p className="text-muted-foreground text-sm">
											Posted a new screenshot.
										</p>
									</div>
								</li>
							);
						})}
					</ul>
				</div>
			</div>
		</div>
	);
}

/** Team colour studio light: what an in-game look avatar gets with no backdrop item. */
const TEAM_SPOT =
	"radial-gradient(90% 90% at 50% 32%, oklch(0.55 0.13 25), oklch(0.33 0.09 22) 60%, oklch(0.2 0.05 20))";

/**
 * Backdrops behind in-game look avatars, at the sizes the site uses. The
 * first row has no item: the team colour the avatar gets by default.
 */
function Backdrops() {
	const rows: { id: string | null; name: string }[] = [
		{ id: null, name: "No item (team colour)" },
		...flairOfKind("backdrop").map((item) => ({
			id: item.id,
			name: item.name,
		})),
	];
	return (
		<ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
			{rows.map((row, i) => (
				<li
					className="bg-card space-y-3 rounded-xl border p-3"
					data-backdrop-row={i}
					key={row.name}
				>
					<div className="flex items-end gap-3">
						{["size-20", "size-10", "size-7", "size-5"].map((size) => (
							<span
								className="rounded-full"
								key={size}
								style={row.id ? undefined : { background: TEAM_SPOT }}
							>
								<PlayerAvatar
									context="profile"
									flair={row.id ? { backdrop: row.id } : null}
									steamId={steam(1)}
								>
									<WornStandIn className={size} slot={i} />
								</PlayerAvatar>
							</span>
						))}
					</div>
					<p className="truncate text-xs font-medium">{row.name}</p>
				</li>
			))}
		</ul>
	);
}

/** Same markup as the header of u/[steamId]/page.tsx (with a banner worn). */
function ProfileHeaderSample({
	owner,
	flair,
}: {
	owner: Sample;
	flair: FlairLoadout;
}) {
	const author = asAuthor({ ...owner, flair }, 57);
	return (
		<header className="overflow-hidden rounded-xl border">
			<ProfileBanner flair={flair} steamId={owner.steamId} />
			<div className="relative -mt-7 flex flex-wrap items-end justify-between gap-3 px-4 pb-4">
				<div className="flex items-end gap-3">
					<AuthorAvatar
						author={author}
						className="ring-background size-20 ring-4"
						context="profile"
					/>
					<div className="min-w-0 self-start pt-9">
						<h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
							<PlayerName
								context="profile"
								flair={flair}
								nameColor={owner.nameColor}
								steamId={owner.steamId}
							>
								{owner.name}
							</PlayerName>
							<RoleBadge badge={author.badge} />
						</h1>
						<p className="text-muted-foreground text-xs">
							Level 57 · Enlisted on 3 Mar 2021 (2nd Gen)
						</p>
					</div>
				</div>
			</div>
		</header>
	);
}

function SettingsSample() {
	const { look, setLook } = useLook();
	const [equipped, setEquipped] = useState<FlairLoadout>({
		backdrop: "backdrop-dusk",
		banner: "banner-dusk",
		effect: "effect-sparkle",
		frame: "frame-spectrum",
		hat: "hat-crown",
		nameStyle: "name-spectrum",
		nameplate: "plate-spectrum",
	});
	return (
		<FlairSettingsView
			equipped={equipped}
			onEquip={(kind, id) =>
				setEquipped((old) => ({ ...old, [kind]: id ?? undefined }))
			}
			onShowOthers={(flairOthers) => setLook({ flairOthers })}
			owned={SAMPLE_OWNED}
			self={SELF}
			showOthers={look.flairOthers}
		/>
	);
}

export function FlairPreviewBoard() {
	return (
		<PageContainer className="space-y-10">
			<PageHeader
				description="Dev only. Sample players and static data, no API calls."
				title="Flair preview"
			/>
			<Section title="Profile header">
				<div className="space-y-4">
					<ProfileHeaderSample
						flair={{
							banner: "banner-spectrum",
							effect: "effect-sparkle",
							frame: "frame-spectrum",
							hat: "hat-crown",
							nameStyle: "name-spectrum",
						}}
						owner={pick(0)}
					/>
					<ProfileHeaderSample
						flair={{
							banner: "banner-sea",
							effect: "effect-snow",
							frame: "frame-laurel",
							hat: "hat-halo",
							nameStyle: "name-glow",
						}}
						owner={pick(4)}
					/>
				</div>
			</Section>
			<Section title="Backdrops behind in-game look avatars">
				<Backdrops />
			</Section>
			<Section title="List rows">
				<ListRows />
			</Section>
			<Section title="Every item">
				<Catalogue />
			</Section>
			<Section title="Settings">
				<div className="max-w-3xl">
					<SettingsSample />
				</div>
			</Section>
		</PageContainer>
	);
}
