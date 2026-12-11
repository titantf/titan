"use client";

import type {
	WardrobeItemDto,
	WardrobeResponse,
	WardrobeUnlockResult,
} from "@hype/contracts/wardrobe";
import type { WardrobeKind } from "@hype/contracts/wardrobe-catalog";
import { formatPlay } from "@hype/contracts/wardrobe-catalog";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookmarkIcon, ClockIcon, PlayIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toastError } from "@/components/commerce/use-api-error";
import { PopIcon } from "@/components/core/micro/pop-icon";
import { RubberThumb } from "@/components/core/micro/rubber-thumb";
import { SloshGauge } from "@/components/core/micro/slosh-gauge";
import { PageContainer } from "@/components/site/page-header";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { useAttemptKeys } from "@/lib/attempt-keys";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";
import { progressOf } from "./state";
import { PreviewDialog } from "./wardrobe-dialog";
import { KindChip, Price, Progress } from "./wardrobe-parts";

type Item = WardrobeItemDto;

const GOAL_KEY = "hype-wardrobe-goal";
const WARDROBE_KEY = ["wardrobe"] as const;

const FILTERS: { label: string; value: "all" | WardrobeKind }[] = [
	{ label: "All", value: "all" },
	{ label: "Stances", value: "stance" },
	{ label: "Taunts", value: "taunt" },
	{ label: "Avatars", value: "avatar" },
	{ label: "Unusual", value: "unusual" },
];

/** The pinned goal of a signed-out visitor, kept on this device. */
function useLocalGoal() {
	const [goal, setGoal] = useState<string | null>(null);
	useEffect(() => {
		try {
			setGoal(localStorage.getItem(GOAL_KEY));
		} catch {
			// Storage blocked: the goal lives for this visit only.
		}
	}, []);
	const save = (id: string | null) => {
		setGoal(id);
		try {
			if (id) {
				localStorage.setItem(GOAL_KEY, id);
			} else {
				localStorage.removeItem(GOAL_KEY);
			}
		} catch {
			// As above.
		}
	};
	return [goal, save] as const;
}

function Tile({
	item,
	balance,
	owned,
	rate,
	pinned,
	onPin,
	onOpen,
}: {
	item: Item;
	balance: number | null;
	owned: boolean;
	rate: number;
	pinned: boolean;
	onPin: () => void;
	onOpen: () => void;
}) {
	return (
		<li className="group relative flex flex-col overflow-hidden rounded-2xl bg-card ring-1 ring-border/60 transition-shadow hover:shadow-[0_12px_32px_-12px_rgb(0_0_0/0.35)]">
			<button
				aria-label={`Preview ${item.name}`}
				className="relative block aspect-[3/4] overflow-hidden bg-[#4a1d19] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
				onClick={onOpen}
				type="button"
			>
				{/* biome-ignore lint/performance/noImgElement: static preview art */}
				<img
					alt=""
					className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
					height={400}
					loading="lazy"
					src={item.image}
					width={300}
				/>
				<span className="absolute top-2.5 left-2.5">
					<KindChip kind={item.kind} />
				</span>
				{item.clip ? (
					<span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 font-semibold text-[11px] text-white backdrop-blur-sm">
						<PlayIcon aria-hidden="true" className="size-3 fill-current" />
						Moves
					</span>
				) : null}
			</button>
			{owned ? null : (
				<button
					aria-label={
						pinned ? `Unpin ${item.name}` : `Pin ${item.name} as your goal`
					}
					aria-pressed={pinned}
					className={cn(
						"absolute top-2 right-2 grid size-8 place-items-center rounded-full outline-none backdrop-blur-sm transition-colors focus-visible:ring-2 focus-visible:ring-white",
						pinned
							? "bg-white text-black"
							: "bg-black/45 text-white hover:bg-black/60"
					)}
					onClick={onPin}
					title={pinned ? "Your goal" : "Play toward this"}
					type="button"
				>
					<PopIcon fill on={pinned}>
						<BookmarkIcon className="size-4" />
					</PopIcon>
				</button>
			)}
			<div className="flex flex-1 flex-col gap-3 p-3.5">
				<h3 className="font-bold text-[15px] leading-tight">{item.name}</h3>
				<Price item={item} />
				<div className="mt-auto">
					<Progress balance={balance} item={item} owned={owned} rate={rate} />
				</div>
			</div>
		</li>
	);
}

/** The pinned item: the thing you're playing toward, with a liquid gauge. */
function GoalCard({
	item,
	balance,
	rate,
	onUnpin,
	onOpen,
}: {
	item: Item | undefined;
	balance: number | null;
	rate: number;
	onUnpin: () => void;
	onOpen: (item: Item) => void;
}) {
	if (!item) {
		return (
			<div className="flex items-center gap-3 rounded-2xl border border-dashed px-4 py-3.5 text-muted-foreground text-sm">
				<BookmarkIcon aria-hidden="true" className="size-4 shrink-0" />
				Pin something you want and it waits here, with how much play is left.
			</div>
		);
	}
	const p = balance === null ? null : progressOf(item, balance, rate);
	let status = `${item.hours} h of play`;
	if (p?.ready) {
		status = "Ready to unlock";
	} else if (p) {
		status = `${formatPlay(p.hoursLeft)} to go`;
	}
	return (
		<section
			aria-label="Your goal"
			className="flex items-center gap-4 rounded-2xl bg-card p-3 ring-1 ring-border/60"
		>
			<button
				aria-label={`Preview ${item.name}`}
				className="size-20 shrink-0 overflow-hidden rounded-xl bg-[#4a1d19] outline-none focus-visible:ring-2 focus-visible:ring-ring"
				onClick={() => onOpen(item)}
				type="button"
			>
				{/* biome-ignore lint/performance/noImgElement: static preview art */}
				<img
					alt=""
					className="size-full object-cover"
					height={80}
					src={item.image}
					width={80}
				/>
			</button>
			<div className="min-w-0 flex-1 space-y-2">
				<div className="flex flex-wrap items-baseline justify-between gap-x-3">
					<p className="min-w-0 truncate">
						<span className="text-muted-foreground text-xs uppercase tracking-wide">
							Your goal ·{" "}
						</span>
						<span className="font-bold">{item.name}</span>
					</p>
					<p className="font-semibold text-sm tabular-nums">{status}</p>
				</div>
				<SloshGauge
					label={`Progress toward ${item.name}`}
					value={p?.percent ?? 0}
				/>
				<button
					className="text-muted-foreground text-xs underline-offset-2 hover:text-foreground hover:underline"
					onClick={onUnpin}
					type="button"
				>
					Unpin
				</button>
			</div>
		</section>
	);
}

/**
 * /wardrobe: stances, taunt loops, animated avatars and unusual effects,
 * priced in hours of play and unlocked with credits. The catalogue, what the
 * player owns and their goal come from `GET /api/wardrobe`. With `live3d` an
 * opened item shows on a live 3D figure (wardrobe-3d.tsx); the tiles keep
 * their pictures.
 */
export function WardrobeView({
	initial,
	live3d = false,
}: {
	initial: WardrobeResponse;
	live3d?: boolean;
}) {
	const { data: me } = useMe();
	const signedIn = Boolean(me);
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempts = useAttemptKeys();
	const key = [...WARDROBE_KEY, me?.user.id ?? null] as const;
	const { data = initial } = useQuery({
		// The server answer is for the viewer the page was rendered for.
		initialData: (initial.owned !== null) === signedIn ? initial : undefined,
		queryFn: () => api.get<WardrobeResponse>("/api/wardrobe"),
		queryKey: key,
		staleTime: 30_000,
	});
	const rate = data.creditCentsPerHour;
	const balance = me ? me.balances.credits : null;
	const owned = data.owned ?? [];
	const viewer = balance === null ? null : { balance, owned };

	const [localGoal, setLocalGoal] = useLocalGoal();
	const goal = signedIn ? data.goal : localGoal;
	const patch = (fn: (d: WardrobeResponse) => WardrobeResponse) =>
		queryClient.setQueryData<WardrobeResponse>(key, (d) => (d ? fn(d) : d));
	const refresh = () =>
		Promise.all([
			invalidateMe(),
			queryClient.invalidateQueries({ queryKey: WARDROBE_KEY }),
		]);

	const saveGoal = useMutation({
		mutationFn: (itemId: string | null) =>
			api.put<{ itemId: string | null }>("/api/wardrobe/goal", { itemId }),
		onError: async (e) => {
			toastError(e);
			await queryClient.invalidateQueries({ queryKey: WARDROBE_KEY });
		},
		onMutate: (itemId) => patch((d) => ({ ...d, goal: itemId })),
		onSuccess: (res) => patch((d) => ({ ...d, goal: res.itemId })),
	});
	const setGoal = (id: string | null) =>
		signedIn ? saveGoal.mutate(id) : setLocalGoal(id);

	const unlock = useMutation({
		meta: { refreshed: true },
		mutationFn: (item: Item) =>
			api.post<WardrobeUnlockResult>(
				`/api/wardrobe/${encodeURIComponent(item.id)}/unlock`,
				undefined,
				{ idempotencyKey: attempts.keyFor(`unlock:${item.id}`) }
			),
		onError: async (e, item) => {
			attempts.settle(`unlock:${item.id}`, e);
			toastError(e);
			await refresh();
		},
		onSuccess: async (res, item) => {
			attempts.done(`unlock:${item.id}`);
			patch((d) => ({
				...d,
				goal: d.goal === res.itemId ? null : d.goal,
				owned: [...new Set([...(d.owned ?? []), res.itemId])],
			}));
			toast.success(`${item.name} unlocked. It's yours.`);
			await refresh();
		},
	});

	const [filter, setFilter] =
		useState<(typeof FILTERS)[number]["value"]>("all");
	const [open, setOpen] = useState<Item | null>(null);
	const items = data.items.filter((i) => filter === "all" || i.kind === filter);
	const goalItem = data.items.find(
		(i) => i.id === goal && !owned.includes(i.id)
	);

	return (
		<PageContainer className="space-y-6">
			{/* The hero: the stage the renders are shot on, a dancer on it. The figure
			    stays inside the card (hat included), so nothing pokes into the page top. */}
			<header className="wardrobe-hero relative isolate overflow-hidden rounded-3xl px-6 pt-8 pb-7 text-white sm:px-10 sm:py-12">
				<div className="relative z-10 max-w-md space-y-4">
					<p className="font-bold text-[13px] text-white/70 uppercase tracking-[0.18em]">
						Earned by playing
					</p>
					<h1 className="font-display font-extrabold text-[clamp(2.75rem,11vw,4.5rem)] uppercase leading-[0.88]">
						The Wardrobe
					</h1>
					<p className="text-[15px] text-white/80">
						Stances, taunts, animated avatars and unusual effects. Every price
						is hours of play on Titan servers.
					</p>
					<div className="inline-flex items-center gap-2 rounded-full bg-black/30 px-3.5 py-2 font-semibold text-sm backdrop-blur-sm">
						<ClockIcon aria-hidden="true" className="size-4" />
						{balance === null
							? `1 hour of play earns ${formatCredits(rate)}`
							: `Your ${formatCredits(balance)} is ${formatPlay(balance / rate)} of play`}
					</div>
				</div>
				{/* biome-ignore lint/performance/noImgElement: static hero art */}
				<img
					alt=""
					className="wardrobe-hero-figure pointer-events-none absolute right-[-4%] bottom-0 h-full w-auto max-w-none select-none sm:right-[4%]"
					height={640}
					src="/wardrobe/taunt-kazotsky.webp"
					width={480}
				/>
			</header>

			<GoalCard
				balance={balance}
				item={goalItem}
				onOpen={setOpen}
				onUnpin={() => setGoal(null)}
				rate={rate}
			/>

			<div className="flex items-center gap-3">
				<fieldset
					className="relative isolate flex min-w-0 flex-1 rounded-full bg-muted p-1 sm:max-w-xl"
					data-quiet-tabs=""
				>
					<legend className="sr-only">Show</legend>
					<RubberThumb
						count={FILTERS.length}
						index={FILTERS.findIndex((f) => f.value === filter)}
					/>
					{FILTERS.map((f) => (
						<button
							aria-pressed={f.value === filter}
							className={cn(
								"flex h-9 min-w-0 flex-1 items-center justify-center rounded-full px-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
								f.value === filter
									? "font-bold text-foreground"
									: "font-medium text-muted-foreground hover:text-foreground"
							)}
							key={f.value}
							onClick={() => setFilter(f.value)}
							type="button"
						>
							<span className="truncate">{f.label}</span>
						</button>
					))}
				</fieldset>
			</div>

			<ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
				{items.map((item) => (
					<Tile
						balance={balance}
						item={item}
						key={item.id}
						onOpen={() => setOpen(item)}
						onPin={() => setGoal(goal === item.id ? null : item.id)}
						owned={owned.includes(item.id)}
						pinned={goal === item.id}
						rate={rate}
					/>
				))}
			</ul>

			<PreviewDialog
				balance={balance}
				item={open}
				live3d={live3d}
				onClose={() => setOpen(null)}
				onUnlock={(item) => unlock.mutate(item)}
				pending={unlock.isPending}
				rate={rate}
				viewer={viewer}
			/>
		</PageContainer>
	);
}
