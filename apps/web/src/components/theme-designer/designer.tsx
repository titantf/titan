"use client";

import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { useMediaQuery } from "@hype/ui/hooks/use-media-query";
import { ShuffleIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { type ReactNode, useEffect, useState } from "react";

import { useHydrated } from "@/hooks/use-hydrated";

import { previewPlayerOf } from "./preview-player";
import type { PreviewPlayer } from "./preview-profile";
import { TopBar } from "./top-bar";
import { UndoButtons, useUndoKeys } from "./undo-buttons";
import { type Designer, useDesigner, type Working } from "./use-designer";
import { useSharedLink } from "./use-shared-link";
import { useSurprise } from "./use-surprise";

/** As tall as the window under the site's own bar; only the panel scrolls. */
const WIDE_PAGE =
	"lg:flex lg:h-[calc(100dvh-var(--shell-chrome,0rem)-var(--page-top,0rem))] lg:min-h-0 lg:flex-col lg:gap-3 lg:overflow-y-clip lg:pb-3";
const COLUMNS = "lg:flex lg:min-h-0 lg:flex-1 lg:gap-4";
const STAGE =
	"h-(--stage) max-lg:-mx-(--page-side) lg:h-auto lg:min-w-0 lg:flex-1 lg:rounded-2xl";
const PANEL = "lg:w-[340px] lg:shrink-0 xl:w-[400px]";

const TabLoading = () => <Skeleton className="h-64 rounded-xl" />;

/*
 * All of it draws after the member's designs came in, so none of it is in the
 * page's first load (scripts/webperf/bundle-budget.ts). The preview (a whole
 * profile) and Scene are fetched next to the designs, the other tabs on a
 * click.
 */
const Preview = dynamic(() => import("./preview").then((m) => m.Preview), {
	loading: () => <Skeleton className={`rounded-none ${STAGE}`} />,
	ssr: false,
});
const SceneTab = dynamic(() => import("./scene-tab").then((m) => m.SceneTab), {
	loading: TabLoading,
	ssr: false,
});
const ColorsTab = dynamic(
	() => import("./colors-tab").then((m) => m.ColorsTab),
	{ loading: TabLoading, ssr: false }
);
const ExtrasTab = dynamic(
	() => import("./extras-tab").then((m) => m.ExtrasTab),
	{ loading: TabLoading, ssr: false }
);
const FontsTab = dynamic(() => import("./fonts-tab").then((m) => m.FontsTab), {
	loading: TabLoading,
	ssr: false,
});
const PageTab = dynamic(() => import("./page-tab").then((m) => m.PageTab), {
	loading: TabLoading,
	ssr: false,
});
const MotionTab = dynamic(
	() => import("./motion-tab").then((m) => m.MotionTab),
	{ loading: TabLoading, ssr: false }
);

/** Fetches what shows first while the designs are on their way. */
function useFirstParts() {
	useEffect(() => {
		for (const part of [import("./preview"), import("./scene-tab")]) {
			// What failed here is fetched again when it is drawn.
			part.catch(() => undefined);
		}
	}, []);
}

function Page({ children }: { children: ReactNode }) {
	return (
		<div
			className={`[--stage:max(44dvh,330px)] ${WIDE_PAGE}`}
			data-shell-wide=""
		>
			<h1 className="sr-only">Design your own theme</h1>
			{children}
		</div>
	);
}

const LOADING_TILES = [1, 2, 3, 4, 5, 6] as const;

/** The frame of the page while the designs load; nothing moves after it. */
function Loading() {
	return (
		<Page>
			<div className="flex shrink-0 items-center gap-2 max-lg:pb-2">
				<Skeleton className="size-11 lg:size-10" />
				<Skeleton className="h-11 w-40 lg:h-10" />
				<Skeleton className="ml-auto h-11 w-32 lg:h-10" />
			</div>
			<div className={COLUMNS}>
				<Skeleton className={`rounded-none ${STAGE}`} />
				<div className={`space-y-4 max-lg:pt-2 ${PANEL}`}>
					<Skeleton className="h-11 w-full" />
					<div className="grid grid-cols-2 gap-3">
						{LOADING_TILES.map((tile) => (
							<Skeleton className="aspect-video rounded-xl" key={tile} />
						))}
					</div>
				</div>
			</div>
		</Page>
	);
}

const TABS = [
	{ label: "Scene", value: "scene" },
	{ label: "Colours", value: "colors" },
	{ label: "Fonts", value: "fonts" },
	{ label: "Page", value: "page" },
	{ label: "Motion", value: "motion" },
	{ label: "Extras", value: "extras" },
] as const;

/** The tabs with the controls of a design. */
function Panel({
	dark,
	designer,
	player,
	working,
}: {
	dark: boolean;
	designer: Designer;
	player: PreviewPlayer;
	working: Working;
}) {
	return (
		<Tabs className={`gap-0 lg:min-h-0 ${PANEL}`} defaultValue="scene">
			<div className="z-10 bg-background py-2 max-lg:sticky max-lg:top-[calc(var(--stage)+env(safe-area-inset-top))] max-lg:-mx-1 max-lg:px-1 lg:pt-0">
				<TabsList className="h-11! w-full lg:h-10!">
					{TABS.map(({ label, value }) => (
						<TabsTrigger className="px-1" key={value} value={value}>
							{label}
						</TabsTrigger>
					))}
				</TabsList>
			</div>
			<div className="pt-2 pb-8 lg:-mx-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-2 xl:mr-0 xl:pr-1">
				<TabsContent value="scene">
					<SceneTab dark={dark} designer={designer} working={working} />
				</TabsContent>
				<TabsContent value="colors">
					<ColorsTab dark={dark} designer={designer} working={working} />
				</TabsContent>
				<TabsContent value="fonts">
					<FontsTab designer={designer} player={player} working={working} />
				</TabsContent>
				<TabsContent value="page">
					<PageTab
						dark={dark}
						designer={designer}
						player={player}
						working={working}
					/>
				</TabsContent>
				<TabsContent value="motion">
					<MotionTab dark={dark} designer={designer} working={working} />
				</TabsContent>
				<TabsContent value="extras">
					<ExtrasTab designer={designer} player={player} working={working} />
				</TabsContent>
			</div>
		</Tabs>
	);
}

/** The page where a Titan+ member makes a theme of their own (#1783). */
export function ThemeDesigner() {
	const hydrated = useHydrated();
	const wide = useMediaQuery("(min-width: 1024px)");
	const { resolvedTheme } = useTheme();
	const [picked, setPicked] = useState<boolean | null>(null);
	const designer = useDesigner();
	useFirstParts();
	useUndoKeys(designer.go);
	useSharedLink(designer);
	const { pending, surprise } = useSurprise(designer);
	const { working } = designer;

	if (designer.failed && !working) {
		return (
			<Page>
				<div className="space-y-3 py-16 text-center" role="alert">
					<p>Your designs could not be loaded.</p>
					<Button className="h-11 lg:h-10" onClick={designer.retry}>
						Try again
					</Button>
				</div>
			</Page>
		);
	}
	if (!(hydrated && working)) {
		return <Loading />;
	}

	const dark = picked ?? resolvedTheme === "dark";
	const player = previewPlayerOf(designer.me);
	return (
		<Page>
			<div className="max-lg:pb-2">
				<TopBar
					designer={designer}
					surprise={surprise}
					surprising={pending}
					wide={wide}
					working={working}
				/>
			</div>
			{designer.ended ? (
				<p className="text-sm max-lg:pb-2">
					Your designs are kept. They work again with Titan+.
				</p>
			) : null}
			<div className={COLUMNS}>
				<Preview
					actions={
						wide ? null : (
							<Button
								aria-label="Surprise me"
								busy={pending}
								className="size-13 rounded-xl bg-popover/90 shadow-sm backdrop-blur-sm"
								onClick={surprise}
								size="icon"
								variant="ghost"
							>
								<ShuffleIcon aria-hidden="true" />
							</Button>
						)
					}
					className={`z-10 max-lg:sticky max-lg:top-[env(safe-area-inset-top)] ${STAGE}`}
					dark={dark}
					flair={designer.equipped}
					look={working.look}
					onDark={setPicked}
					player={player}
					steps={
						wide ? null : (
							<UndoButtons
								className="flex-col rounded-xl bg-popover/90 p-1 shadow-sm backdrop-blur-sm"
								designer={designer}
							/>
						)
					}
					wide={wide}
				/>
				<Panel
					dark={dark}
					designer={designer}
					player={player}
					working={working}
				/>
			</div>
		</Page>
	);
}
