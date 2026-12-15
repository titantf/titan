// Design preview of the avatar backdrops. The looks on them are the drawn
// class silhouettes (public/avatars/class), standing in for the saved
// see-through pictures of players' in-game looks. Names, scores and messages
// are sample data. Development only: 404 in production.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Num } from "@/components/core/num";
import { PageContainer } from "@/components/site/page-header";
import { BackdropPicker } from "@/components/worn-look/backdrop-picker";
import { BACKDROPS } from "@/components/worn-look/backdrops";
import { WornAvatar } from "@/components/worn-look/worn-avatar";
import type { TfClass } from "@/lib/class-avatar";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Avatar backdrops preview",
};

const SYMBOL_OPEN = /^<svg[^>]*><symbol id="s" (viewBox="[^"]+")>/;

/**
 * A class silhouette as a see-through picture, like a saved look. The files
 * hold one `<symbol>` (for `<use>`), which an `<img>` does not draw, so the
 * symbol becomes the picture itself.
 */
function still(tfClass: TfClass): string {
	const svg = readFileSync(
		join(process.cwd(), "public/avatars/class", `${tfClass}.svg`),
		"utf8"
	)
		.replace(SYMBOL_OPEN, '<svg xmlns="http://www.w3.org/2000/svg" $1>')
		.replace("</symbol></svg>", "</svg>")
		.replaceAll("currentColor", "#241b17");
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const PLAYERS = [
	{ file: "medic", name: "Medic" },
	{ file: "engineer", name: "Engineer" },
	{ file: "pyro", name: "Pyro" },
	{ file: "scout", name: "Scout" },
	{ file: "demoman", name: "Demoman" },
	{ file: "heavy", name: "Heavy" },
	{ file: "sniper", name: "Sniper" },
	{ file: "soldier", name: "Soldier" },
	{ file: "spy", name: "Spy" },
	{ file: "heavy", name: "Heavy" },
	{ file: "spy", name: "Spy" },
	{ file: "pyro", name: "Pyro" },
	{ file: "sniper", name: "Sniper" },
	{ file: "demoman", name: "Demoman" },
] as const satisfies readonly { file: TfClass; name: string }[];

/** Row i of the lists: a player and the backdrop they wear (some wear none). */
const ROWS = [
	{ backdrop: "backdrop-australium", player: 0, score: 48_210 },
	{ backdrop: "backdrop-blueprint", player: 1, score: 44_870 },
	{ backdrop: "backdrop-stage", player: 2, score: 41_305 },
	{ backdrop: null, player: 3, score: 37_990 },
	{ backdrop: "backdrop-badlands", player: 4, score: 33_412 },
	{ backdrop: "backdrop-bullseye", player: 5, score: 30_066 },
	{ backdrop: "backdrop-coldfront", player: 6, score: 28_754 },
	{ backdrop: "backdrop-spectrum", player: 7, score: 25_120 },
	{ backdrop: "backdrop-hazard", player: 8, score: 22_603 },
] as const;

const CHAT = [
	{ backdrop: "backdrop-night", player: 10, text: "who took my sandvich" },
	{
		backdrop: "backdrop-comic",
		player: 5,
		text: "it was like that when I got here",
	},
	{ backdrop: null, player: 3, text: "gg, one more?" },
	{ backdrop: "backdrop-camo", player: 12, text: "you can't see me" },
] as const;

const SIZES = [24, 32, 40, 56, 96, 160] as const;
const SIZE_ROWS = [
	{ backdrop: "backdrop-stage", player: 2 },
	{ backdrop: "backdrop-sunburst", player: 0 },
	{ backdrop: "backdrop-coldfront", player: 6 },
	{ backdrop: "backdrop-checker", player: 3 },
] as const;

const HOUR = 3_600_000;

export default function BackdropPreview() {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const savedAt = new Date(Date.now() - 2 * HOUR).toISOString();
	return (
		<PageContainer className="max-w-5xl space-y-10">
			<header className="space-y-1.5">
				<h1 className="font-bold font-display text-3xl">Avatar backdrops</h1>
				<p className="max-w-prose text-muted-foreground">
					The ground behind your in-game look, wherever it stands in for your
					avatar. One more kind of Flair: you own them, and you wear one at a
					time.
				</p>
			</header>

			<section className="space-y-4" data-shot="picker">
				<h2 className="font-bold font-display text-xl">Pick yours</h2>
				<BackdropPicker
					name="Medic"
					owned={[
						"backdrop-crate",
						"backdrop-bullseye",
						"backdrop-blueprint",
						"backdrop-sunburst",
						"backdrop-night",
					]}
					savedAt={savedAt}
					still={still("medic")}
					worn="backdrop-sunburst"
				/>
			</section>

			<section className="space-y-4" data-shot="all">
				<h2 className="font-bold font-display text-xl">
					All {BACKDROPS.length}, on every class
				</h2>
				<ul className="grid grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-5 lg:grid-cols-7">
					{BACKDROPS.map((backdrop, i) => {
						const player = PLAYERS[i % PLAYERS.length];
						return (
							<li
								className="flex flex-col items-center gap-2 text-center"
								key={backdrop.id}
							>
								<WornAvatar
									backdrop={backdrop.id}
									className="aspect-square w-full max-w-28"
									context="profile"
									name={player.name}
									size={0}
									still={still(player.file)}
								/>
								<span className="leading-tight">
									<span className="block font-semibold text-sm">
										{backdrop.name}
									</span>
									<span className="block text-muted-foreground text-xs">
										{player.name}
									</span>
								</span>
							</li>
						);
					})}
				</ul>
			</section>

			<div className="grid gap-10 md:grid-cols-2">
				<section className="min-w-0 space-y-3 self-start" data-shot="rows">
					<h2 className="font-bold font-display text-xl">On a leaderboard</h2>
					<ol className="divide-y rounded-2xl bg-card px-3">
						{ROWS.map((row, i) => {
							const player = PLAYERS[row.player];
							return (
								<li
									className="flex items-center gap-3 py-2"
									data-flair-context="list"
									key={player.file}
								>
									<span className="w-5 text-center font-semibold text-muted-foreground text-sm tabular-nums">
										{i + 1}
									</span>
									<WornAvatar
										backdrop={row.backdrop}
										name={player.name}
										size={36}
										still={still(player.file)}
									/>
									<span className="min-w-0 flex-1 truncate font-semibold text-sm">
										{player.name}
									</span>
									<span className="font-semibold text-sm tabular-nums">
										<Num value={row.score} />
									</span>
								</li>
							);
						})}
					</ol>
				</section>

				<div className="min-w-0 space-y-10">
					<section className="space-y-3" data-shot="chat">
						<h2 className="font-bold font-display text-xl">In chat</h2>
						<ul className="space-y-3 rounded-2xl bg-card p-3">
							{CHAT.map((line) => {
								const player = PLAYERS[line.player];
								return (
									<li
										className="flex items-start gap-2.5"
										data-flair-context="list"
										key={line.text}
									>
										<WornAvatar
											backdrop={line.backdrop}
											name={player.name}
											size={28}
											still={still(player.file)}
										/>
										<p className="min-w-0 text-sm">
											<span className="font-semibold">{player.name}</span>
											<span className="block text-muted-foreground">
												{line.text}
											</span>
										</p>
									</li>
								);
							})}
						</ul>
					</section>

					<section className="space-y-3" data-shot="sizes">
						<h2 className="font-bold font-display text-xl">Every size</h2>
						<div className="space-y-3 overflow-x-auto">
							{SIZE_ROWS.map((row) => {
								const player = PLAYERS[row.player];
								return (
									<div className="flex items-end gap-3" key={row.backdrop}>
										{SIZES.map((size) => (
											<WornAvatar
												backdrop={row.backdrop}
												key={size}
												size={size}
												still={still(player.file)}
											/>
										))}
									</div>
								);
							})}
						</div>
					</section>
				</div>
			</div>
		</PageContainer>
	);
}
