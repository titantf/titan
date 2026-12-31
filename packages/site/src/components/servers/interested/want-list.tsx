"use client";

import type { InterestedState } from "@hype/contracts/interested";
import type { PickKind } from "@hype/contracts/interested-limits";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon, UsersIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useState } from "react";

import { FilterChip } from "@/components/site/filter-chip";
import { SignInLink } from "@/components/site/sign-in-link";
import { useMe } from "@/hooks/use-me";
import { useStoredValue } from "@/hooks/use-stored-value";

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
/** Rows until "Show all". */
const SHOWN = { card: 3, page: 6 } as const;
/** Its own margins replace the gap of the section: 12px stay below it. */
const CHIP_ROW =
	"-mx-4 -mt-1 mb-2 flex gap-1.5 overflow-x-auto px-4 py-1 [scrollbar-width:none] md:mx-0 md:px-1";
const LOADING = ["a", "b", "c", "d"];

/**
 * page: rows as wide as the Play page. card: a card of its own in a narrow
 * column (Titan Desktop's Home), the same at every width: the picture and the
 * name, who wants it and the button under them, and no filter.
 */
type ListLook = keyof typeof SHOWN;

const PICTURE =
	"h-14 w-18 shrink-0 rounded-xl md:h-full md:w-30 md:rounded-none md:[mask-image:linear-gradient(to_right,#000_55%,transparent)] xl:w-38";
const HEAD =
	"flex min-w-0 basis-full items-center gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring md:basis-auto md:flex-1 md:self-stretch";

const LOOKS = {
	card: {
		button: "min-w-26",
		head: "flex min-w-0 basis-full items-center gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring",
		name: "line-clamp-1 text-base",
		people: "page",
		picture: "h-11 w-15 shrink-0 rounded-lg",
		row: "rounded-2xl bg-tint p-3",
	},
	page: {
		button: "min-w-26 md:w-31 xl:w-33",
		head: HEAD,
		name: "line-clamp-2 text-lg md:max-xl:text-base xl:line-clamp-1",
		people: "list",
		picture: PICTURE,
		row: "rounded-[20px] bg-card p-3 md:h-20 md:flex-nowrap md:gap-x-4 md:py-0 md:pr-4 md:pl-0",
	},
} as const;

/** The picture and the name open its page; a new pick has none yet. */
function RowHead({
	children,
	className,
	href,
}: {
	children: ReactNode;
	className: string;
	href: string;
}) {
	return href ? (
		<Link className={`${className} group/row`} href={href as Route}>
			{children}
		</Link>
	) : (
		<div className={className}>{children}</div>
	);
}

function Row({ look, state }: { look: ListLook; state: InterestedState }) {
	const { kind } = state;
	const { button, head, name, people, picture, row } = LOOKS[look];
	const Icon = kind === "server" ? null : WANT_KINDS[kind].Icon;
	return (
		<li
			className={cn(
				"flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5 overflow-hidden",
				row
			)}
		>
			<RowHead className={head} href={state.href}>
				<WantPicture
					className={picture}
					height={80}
					kind={kind}
					map={state.map}
					width={152}
				/>
				<span className="min-w-0">
					<span
						className={cn(
							"font-display font-extrabold leading-tight group-hover/row:underline",
							name
						)}
					>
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
			<InterestedPeople className="shrink-0" look={people} state={state} />
			<div className="flex shrink-0 justify-end">
				<WantButton className={button} state={state} />
			</div>
		</li>
	);
}

/** Puts anything there is to play on the list. */
export function PickButton() {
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
			<SignInLink
				callbackURL="/servers"
				className={buttonVariants({ size: "sm", variant: "secondary" })}
			>
				{inside}
			</SignInLink>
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
		<Button busy={busy} onClick={press} size="sm" variant="secondary">
			{icon}
			{label}
		</Button>
	) : (
		<SignInLink
			callbackURL="/servers"
			className={buttonVariants({ size: "sm", variant: "secondary" })}
		>
			{icon}
			Start a party
		</SignInLink>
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

function LoadingRows({ look }: { look: ListLook }) {
	return look === "card" ? (
		<Skeleton className="h-28 w-full rounded-2xl" />
	) : (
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

/**
 * Everything players want right now, playlists, maps, missions, contracts and
 * records in one list, with who wants it, how many are missing and one button.
 * What the player takes part in comes first, then what needs the fewest.
 */
export function WantItems({ look = "page" }: { look?: ListLook }) {
	const { data, isError, isPending, refetch } = useInterestedList();
	const filter = useFilter();
	const card = look === "card";
	const kind = card ? null : filter.kind;
	const { pick } = filter;
	const [all, setAll] = useState(false);
	const items = data?.items ?? [];
	const found = kind ? items.filter((item) => item.kind === kind) : items;
	const shown = all ? found : found.slice(0, SHOWN[look]);
	const chips = data && !card && items.length > 0 ? kindChips(data, kind) : [];
	const body = () => {
		if (isPending) {
			return <LoadingRows look={look} />;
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
						<Row key={state.target} look={look} state={state} />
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
				{card ? null : <WantTiles kind={items.length > 0 ? kind : null} />}
			</>
		);
	};
	return (
		<>
			{chips.length > 0 ? (
				<fieldset className={CHIP_ROW}>
					<legend className="sr-only">Show</legend>
					<FilterChip
						count={items.length}
						onClick={() => pick(null)}
						pressed={kind === null}
					>
						All
					</FilterChip>
					{chips.map(({ count, kind: key }) => (
						<FilterChip
							count={count}
							key={key}
							onClick={() => pick(key)}
							pressed={kind === key}
						>
							{WANT_KINDS[key].many}
						</FilterChip>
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
		</>
	);
}

/** "Who wants to play" on the Play page (#2202). */
export function WantList() {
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
			<WantItems />
		</section>
	);
}
