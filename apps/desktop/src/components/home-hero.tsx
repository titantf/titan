import { Button } from "@hype/ui/components/button";
import { cn } from "cn";
import { FolderIcon, ImageIcon, PlayIcon, SquareIcon } from "lucide-react";

import { useFavorites } from "../lib/favorites";
import { idleBlock, stopTip, usePlay } from "../lib/game-run";
import { bestServer, heroScene } from "../lib/home";
import { SCENES } from "../lib/home-assets";
import { updateTip, useUpdateLine } from "../lib/play-update";
import { useAccount, useCommand, useGame, useServers } from "../lib/queries";
import { connectTarget, serverName } from "../lib/servers";
import { openSitePage } from "../lib/site-pages";
import { useTf2Folder } from "../lib/use-tf2-folder";

const SCENE = heroScene(SCENES);

const PILL =
	"h-11 rounded-full px-5 has-data-[icon=inline-start]:pl-5 text-[15px] font-semibold";

/** TF2's state on the picture: a coloured dot and one line. */
function GameLine({
	bottle,
	found,
	known,
	mac,
}: {
	/** The Wine bottle TF2 is in (macOS). */
	bottle?: string | null;
	found: boolean;
	known: boolean;
	mac: boolean;
}) {
	const here = mac ? "this Mac" : "this PC";
	let text = "Team Fortress 2 · looking for it…";
	if (known) {
		text = found
			? `Team Fortress 2 · found ${bottle ? `in ${bottle}` : `on ${here}`}`
			: `Team Fortress 2 · not found on ${here}`;
	}
	return (
		<p className="flex items-center gap-2 font-semibold text-sm">
			<span
				aria-hidden="true"
				className={cn(
					"size-2 rounded-full",
					// The hero's picture is dark in both themes, so the dot is too bright
					// for a page on purpose and never follows the theme.
					!known && "bg-white/50",
					known && found && "bg-[oklch(0.72_0.17_150)]",
					known && !found && "bg-[oklch(0.704_0.191_22.216)]"
				)}
			/>
			{text}
		</p>
	);
}

/** The pack updated before TF2 starts (#1442), and Play now to skip it. */
function HeroUpdate({ play }: { play: ReturnType<typeof usePlay> }) {
	const line = useUpdateLine(play.updating);
	const blocked = idleBlock(play.idle);
	return (
		<>
			<span
				className={cn(
					PILL,
					"inline-flex min-w-0 items-center gap-2 bg-brand text-brand-foreground tabular-nums"
				)}
				data-hold-tip=""
				title={updateTip(play.updating)}
			>
				<span
					aria-hidden="true"
					className="size-2 shrink-0 rounded-full bg-current motion-safe:animate-pulse"
				/>
				<span className="truncate">{line}</span>
			</span>
			<Button
				className={cn(PILL, "bg-white text-black hover:bg-white/85")}
				data-hold-tip=""
				disabled={play.launching || Boolean(blocked)}
				onClick={play.launch}
				title={blocked ?? "Skips the update"}
			>
				<PlayIcon className="fill-current" data-icon="inline-start" />
				Play now
			</Button>
		</>
	);
}

/** PLAY, or PLAYING with Stop beside it while TF2 runs. */
function HeroPlay({
	found,
	play,
}: {
	found: boolean;
	play: ReturnType<typeof usePlay>;
}) {
	if (!play.running && play.updating.length > 0) {
		return <HeroUpdate play={play} />;
	}
	const blocked = idleBlock(play.idle);
	if (!play.running) {
		return (
			<Button
				className={cn(
					PILL,
					"bg-brand text-brand-foreground uppercase hover:bg-brand/90"
				)}
				data-hold-tip=""
				disabled={!found || play.launching || Boolean(blocked)}
				onClick={play.launch}
				title={blocked ?? play.status}
			>
				<PlayIcon className="fill-current" data-icon="inline-start" />
				Play
			</Button>
		);
	}
	return (
		<>
			<span
				className={cn(
					PILL,
					"inline-flex items-center gap-2 bg-brand text-brand-foreground uppercase"
				)}
				data-hold-tip=""
				title={play.status}
			>
				<span aria-hidden="true" className="size-2 rounded-full bg-current" />
				{play.stopping ? "Closing" : "Playing"}
			</span>
			{play.canStop ? (
				<Button
					className={cn(PILL, "bg-white text-black hover:bg-white/85")}
					data-hold-tip=""
					disabled={play.stopping}
					onClick={play.stop}
					title={stopTip(play)}
				>
					<SquareIcon className="fill-current" data-icon="inline-start" />
					Stop
				</Button>
			) : null}
		</>
	);
}

/**
 * Home's header (Designer 2's mock-up, #654): the hand-picked We Are Titan
 * group shot with TF2's state, PLAY (PLAYING and Stop while TF2 runs) and
 * Quick connect to the busiest server with a free seat. Without TF2: Choose
 * TF2 folder and Look again. The photo credit sits in the bottom corner,
 * with room kept for it beside the buttons; in a narrow header (under 36rem,
 * as in the smallest window) it goes under them instead, so it never covers
 * one (#736).
 */
export function HomeHero() {
	const game = useGame();
	const servers = useServers();
	const { favorites } = useFavorites();
	const play = usePlay();
	const blocked = idleBlock(play.idle);
	const connect = useCommand("connect_server");
	const folder = useTf2Folder();
	const install = game.data?.install;
	const known = game.data !== undefined;
	const missing = known && !install;
	const plus = useAccount().data?.plus ?? false;
	const best = bestServer(servers.data ?? [], favorites, plus);

	let headline = "Looking for TF2";
	if (play.running) {
		headline = "In game";
	} else if (play.updating.length > 0) {
		headline = "Updating";
	} else if (install) {
		headline = "Ready to play";
	} else if (missing) {
		headline = "Find your TF2";
	}

	return (
		<section
			aria-label="Play"
			className="@container relative isolate flex min-h-[16.5rem] flex-col justify-end overflow-hidden rounded-3xl bg-black px-7 pt-10 pb-6 text-white"
		>
			{SCENE ? (
				// biome-ignore lint/performance/noImgElement: a Vite app, no next/image; bundled art
				<img
					alt={SCENE.alt}
					className="pointer-events-none absolute inset-0 -z-20 size-full object-cover object-[center_35%]"
					height={540}
					src={SCENE.src}
					width={960}
				/>
			) : null}
			<div
				aria-hidden="true"
				className="absolute inset-0 -z-10 bg-gradient-to-r from-black/75 via-black/35 to-transparent"
			/>
			<div
				aria-hidden="true"
				className="absolute inset-x-0 bottom-0 -z-10 h-2/3 bg-gradient-to-t from-black/70 to-transparent"
			/>
			<GameLine
				bottle={game.data?.bottle}
				found={Boolean(install)}
				known={known}
				mac={game.data?.platform === "macos"}
			/>
			<h1 className="mt-2 font-display font-extrabold text-[2.6rem] uppercase leading-none tracking-tight">
				{headline}
			</h1>
			<div className="mt-5 flex flex-wrap items-center gap-2 @xl:pr-56">
				{missing ? (
					<>
						<Button
							busy={folder.saving}
							className={cn(
								PILL,
								"bg-brand text-brand-foreground hover:bg-brand/90"
							)}
							onClick={folder.choose}
						>
							<FolderIcon data-icon="inline-start" />
							Choose TF2 folder
						</Button>
						<Button
							className={cn(
								PILL,
								"bg-white/15 text-white backdrop-blur hover:bg-white/25"
							)}
							disabled={game.isFetching}
							onClick={() => game.refetch()}
						>
							Look again
						</Button>
					</>
				) : (
					<>
						<HeroPlay found={Boolean(install)} play={play} />
						{best?.state ? (
							<Button
								className={cn(
									PILL,
									"max-w-full bg-white/15 text-white backdrop-blur hover:bg-white/25"
								)}
								disabled={!install || connect.isPending || Boolean(blocked)}
								onClick={() => connect.mutate({ address: connectTarget(best) })}
								title={blocked ?? "Join the busiest server with a free seat"}
							>
								Quick connect{" "}
								<span className="flex min-w-0 font-normal text-white/80">
									<span className="truncate">{serverName(best)}</span>
									<span className="shrink-0 whitespace-pre">
										{` · ${best.state.players} / ${best.state.slots}`}
									</span>
								</span>
							</Button>
						) : null}
					</>
				)}
			</div>
			{SCENE ? (
				<Button
					className="@xl:absolute @xl:right-4 @xl:bottom-4 @max-xl:mt-4 h-8 @xl:max-w-56 max-w-full @max-xl:self-start rounded-full bg-black/55 px-3 font-semibold text-white text-xs backdrop-blur hover:bg-black/70 hover:text-white has-data-[icon=inline-start]:pl-3"
					onClick={() => openSitePage("/weare")}
					title="See the whole picture wall on titan.tf"
					variant="ghost"
				>
					<ImageIcon data-icon="inline-start" />
					<span className="truncate">
						{SCENE.caption ? `${SCENE.caption} · ` : ""}We Are Titan
					</span>
				</Button>
			) : null}
		</section>
	);
}
