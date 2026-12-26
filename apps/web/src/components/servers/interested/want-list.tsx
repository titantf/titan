"use client";

import type { InterestedState } from "@hype/contracts/interested";
import type { PickKind } from "@hype/contracts/interested-limits";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { PlusIcon, UsersIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useState } from "react";

import { useMe } from "@/hooks/use-me";
import { useStoredValue } from "@/hooks/use-stored-value";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { Chip } from "../chip";
import { useGoToParty } from "../party/use-party";
import { kindChips, kindLine, readKind } from "./interested-model";
import { InterestedPeople } from "./interested-people";
import { useInterestedList } from "./use-interested";
import { WantButton } from "./want-button";
import { WANT_KINDS } from "./want-kinds";
import { WantPicture } from "./want-picture";
import { useWantTarget, WantTiles } from "./want-tiles";

/* The picker's code comes with the first press. */
const TargetPicker = dynamic(
	() => import("../party/target-picker").then((m) => m.TargetPicker),
	{ ssr: false }
);

/** The filter, kept on this device; `?want=contract` in a link wins. */
const FILTER_KEY = "titan.play.want";
const FILTER_PARAM = "want";
const SHOWN = 6;
const CHIP_ROW =
	"-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0";
const LOADING = ["a", "b", "c", "d"];

const PICTURE =
	"h-14 w-18 shrink-0 rounded-xl md:h-full md:w-30 md:rounded-none md:[mask-image:linear-gradient(to_right,#000_55%,transparent)] xl:w-38";
const HEAD =
	"flex min-w-0 basis-full items-center gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring md:basis-auto md:flex-1 md:self-stretch";

/** The picture and the name open its page; a new pick has none yet. */
function RowHead({ children, href }: { children: ReactNode; href: string }) {
	return href ? (
		<Link className={`${HEAD} group/row`} href={href as Route}>
			{children}
		</Link>
	) : (
		<div className={HEAD}>{children}</div>
	);
}

function Row({ state }: { state: InterestedState }) {
	const { kind } = state;
	const Icon = kind === "server" ? null : WANT_KINDS[kind].Icon;
	return (
		<li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5 overflow-hidden rounded-[20px] bg-card p-3 md:h-20 md:flex-nowrap md:gap-x-4 md:py-0 md:pr-4 md:pl-0">
			<RowHead href={state.href}>
				<WantPicture
					className={PICTURE}
					height={80}
					kind={kind}
					map={state.map}
					width={152}
				/>
				<span className="min-w-0">
					<span className="line-clamp-2 font-display font-extrabold text-lg leading-tight group-hover/row:underline md:max-xl:text-base xl:line-clamp-1">
						{state.title}
					</span>
					<span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
						{Icon ? (
							<Icon aria-hidden="true" className="size-3.5 shrink-0" />
						) : null}
						<span className="truncate">{kindLine(state)}</span>
					</span>
				</span>
			</RowHead>
			<InterestedPeople className="shrink-0" look="list" state={state} />
			<div className="flex shrink-0 justify-end">
				<WantButton className="min-w-26 md:w-31 xl:w-33" state={state} />
			</div>
		</li>
	);
}

function PickButton() {
	const { data: me } = useMe();
	const want = useWantTarget();
	const [open, setOpen] = useState(false);
	const [asked, setAsked] = useState(false);
	const inside = (
		<>
			<PlusIcon aria-hidden="true" />
			Pick<span className="max-sm:sr-only"> something</span>
		</>
	);
	if (!me) {
		return (
			<a
				className={buttonVariants({ size: "sm", variant: "secondary" })}
				href={steamSignInUrl("/servers")}
			>
				{inside}
			</a>
		);
	}
	return (
		<>
			<Button
				onClick={() => {
					setAsked(true);
					setOpen(true);
				}}
				size="sm"
				variant="secondary"
			>
				{inside}
			</Button>
			{asked ? (
				<TargetPicker
					onOpenChange={setOpen}
					onPick={want}
					open={open}
					picked={null}
					title="What do you want to play?"
				/>
			) : null}
		</>
	);
}

/** For who has friends to play with already; in a party the way to it. */
function PartyButton() {
	const { data: me } = useMe();
	const { busy, label, press } = useGoToParty();
	const icon = <UsersIcon aria-hidden="true" />;
	return me ? (
		<Button busy={busy} onClick={press} size="sm" variant="ghost">
			{icon}
			{label}
		</Button>
	) : (
		<a
			className={buttonVariants({ size: "sm", variant: "ghost" })}
			href={steamSignInUrl("/servers")}
		>
			{icon}
			Start a party
		</a>
	);
}

function useFilter() {
	const linked = readKind(useSearchParams().get(FILTER_PARAM));
	const [stored, setStored] = useStoredValue(FILTER_KEY);
	// The link's filter, until another is pressed.
	const [left, setLeft] = useState<PickKind | null>(null);
	return {
		kind: linked && linked !== left ? linked : readKind(stored),
		pick: (next: PickKind | null) => {
			setLeft(linked);
			setStored(next);
		},
	};
}

/**
 * "Who wants to play" on the Play page (#2202): everything players want right
 * now, playlists, maps, missions, contracts and records in one list, with who
 * wants it, how many are missing and one button. What the player takes part in
 * comes first, then what needs the fewest.
 */
export function WantList() {
	const { data, isError, isPending, refetch } = useInterestedList();
	const { kind, pick } = useFilter();
	const [all, setAll] = useState(false);
	const items = data?.items ?? [];
	const found = kind ? items.filter((item) => item.kind === kind) : items;
	const shown = all ? found : found.slice(0, SHOWN);
	const chips = data && items.length > 0 ? kindChips(data, kind) : [];
	const body = () => {
		if (isPending) {
			return (
				<>
					<div className="flex gap-1.5">
						{LOADING.map((chip) => (
							<Skeleton className="h-8 w-20 rounded-full" key={chip} />
						))}
					</div>
					<div className="space-y-2">
						{LOADING.map((row) => (
							<Skeleton
								className="h-31.5 w-full rounded-[20px] md:h-20"
								key={row}
							/>
						))}
					</div>
				</>
			);
		}
		if (isError && !data) {
			return (
				<div className="flex flex-wrap items-center gap-3 text-muted-foreground text-sm">
					<p>This list did not load.</p>
					<Button onClick={() => refetch()} size="sm" variant="secondary">
						Try again
					</Button>
				</div>
			);
		}
		if (found.length > 0) {
			return (
				<ul className="space-y-2">
					{shown.map((state) => (
						<Row key={state.target} state={state} />
					))}
				</ul>
			);
		}
		return (
			<>
				<p className="text-muted-foreground text-sm">
					{kind && items.length > 0
						? `Nobody has picked a ${WANT_KINDS[kind].one.toLowerCase()} yet.`
						: "Nobody has picked anything yet. Pick one, and players who want the same join you here."}
				</p>
				<WantTiles kind={items.length > 0 ? kind : null} />
			</>
		);
	};
	return (
		<section
			aria-labelledby="parties-title"
			className="scroll-mt-20 space-y-3"
			id="parties"
		>
			<div className="flex items-center justify-between gap-3">
				<h2
					className="font-display font-extrabold text-xl uppercase md:text-2xl"
					id="parties-title"
				>
					Who wants to play
				</h2>
				<PickButton />
			</div>
			{chips.length > 0 ? (
				<fieldset className={CHIP_ROW}>
					<legend className="sr-only">Show</legend>
					<Chip onPress={() => pick(null)} pressed={kind === null}>
						All <span className="tabular-nums opacity-70">{items.length}</span>
					</Chip>
					{chips.map(({ count, kind: key }) => (
						<Chip key={key} onPress={() => pick(key)} pressed={kind === key}>
							{WANT_KINDS[key].many}{" "}
							<span className="tabular-nums opacity-70">{count}</span>
						</Chip>
					))}
				</fieldset>
			) : null}
			{body()}
			<div className="flex flex-wrap items-center justify-between gap-2">
				{found.length > shown.length ? (
					<Button onClick={() => setAll(true)} size="sm" variant="ghost">
						Show all {found.length}
					</Button>
				) : null}
				<PartyButton />
			</div>
		</section>
	);
}
