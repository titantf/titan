import { cn } from "@hype/ui/lib/utils";

import { SWIPE_ROW } from "./deals-shelf";

/** Six deals and six new items, in the places the real tiles take. */
const SMALL = ["a", "b", "c", "d"];
const NEW = ["a", "b", "c", "d", "e", "f"];

function Lines({ large }: { large?: boolean }) {
	return (
		<div className="flex flex-col gap-2 p-2.5">
			<span
				className={cn(
					"w-3/4 rounded-full bg-tint-strong",
					large ? "h-7" : "h-3.5"
				)}
			/>
			<span className="h-3 w-1/3 rounded-full bg-tint-strong" />
			<span
				className={cn(
					"w-1/2 rounded-full bg-tint-strong",
					large ? "h-8" : "h-5"
				)}
			/>
		</div>
	);
}

function SmallTile({ className }: { className?: string }) {
	return (
		<div
			className={cn(
				"w-39 shrink-0 overflow-hidden rounded-xl bg-card md:w-auto",
				className
			)}
		>
			<div className="h-36 bg-tint" />
			<Lines />
		</div>
	);
}

function Title() {
	return <div className="h-6 w-44 rounded-full bg-tint-strong" />;
}

/** The deals and the new items on their way, only when the first HTML has none. */
export function ShelvesSkeleton() {
	return (
		<div
			aria-hidden
			className="space-y-8 motion-safe:animate-pulse md:space-y-9"
		>
			<div className="space-y-3">
				<Title />
				<div className="space-y-2.5 md:grid md:auto-rows-[minmax(228px,auto)] md:grid-cols-4 md:gap-3 md:space-y-0 lg:grid-cols-5">
					<div className="flex min-h-[372px] flex-col overflow-hidden rounded-xl bg-card md:col-span-2 md:row-span-2">
						<div className="flex-1 bg-tint" />
						<Lines large />
					</div>
					<div className={SWIPE_ROW}>
						<div className="w-39 shrink-0 overflow-hidden rounded-xl bg-card md:order-last md:col-span-2 md:flex md:w-auto lg:order-none">
							<div className="h-36 bg-tint md:h-auto md:w-[45%]" />
							<div className="md:flex-1">
								<Lines />
							</div>
						</div>
						{SMALL.map((key) => (
							<SmallTile key={key} />
						))}
					</div>
				</div>
			</div>
			<div className="space-y-3">
				<Title />
				<div className="md:grid md:grid-cols-4 md:gap-3 lg:grid-cols-6">
					<div className={SWIPE_ROW}>
						{NEW.map((key, index) => (
							<SmallTile
								className={index < 4 ? undefined : "md:hidden lg:block"}
								key={key}
							/>
						))}
					</div>
				</div>
			</div>
		</div>
	);
}
