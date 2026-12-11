"use client";

import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";

import { SettingRow } from "@/components/core/setting-controls";
import { useLook } from "@/hooks/use-look";
import type { NavbarChoice } from "@/lib/navbar";
import {
	DEFAULT_NAVBAR_SHADE,
	NAVBAR_COLOURS,
	NAVBAR_SHADES,
	navbarHex,
} from "@/lib/navbar";

import { useSetNavbar } from "./look-sync";

const OPTION =
	"group/nav flex h-11 items-center gap-2.5 rounded-full pr-4 pl-2 text-left font-semibold text-muted-foreground text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-pressed:bg-muted aria-pressed:text-foreground";

/** The inset line keeps the palest shades apart from a white page. */
const SWATCH =
	"block size-7 shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.1)] transition-transform group-hover/nav:scale-110";

const ACTIVE_SWATCH = "ring-2 ring-foreground ring-offset-2 ring-offset-muted";

/**
 * The navigation bar colour (Settings, Look and feel): Default or one of the
 * old site's eleven colours, its shade, and inverse. Each pick recolours the
 * rail (or the phone's bottom bar) at once and saves to the account.
 */
export function NavbarPicker() {
	const { look } = useLook();
	const { setNavbar } = useSetNavbar();
	const current = look.navbar;
	const shade = current?.shade ?? DEFAULT_NAVBAR_SHADE;
	const pick = (patch: Partial<NavbarChoice>) => {
		if (current) {
			setNavbar({ ...current, ...patch });
		}
	};
	return (
		<div className="space-y-3 py-4">
			<div className="space-y-0.5">
				<p className="text-sm font-medium">Navigation bar</p>
				<p className="text-muted-foreground text-xs">
					The menu down the side, and the bar at the bottom on a phone. Its
					words and icons turn light or dark to stay readable on the colour.
				</p>
			</div>
			{/* biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own box and legend layout into the grid. */}
			<div
				aria-label="Navigation bar colour"
				className="-mx-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4"
				role="group"
			>
				<button
					aria-pressed={current === null}
					className={OPTION}
					onClick={() => setNavbar(null)}
					type="button"
				>
					<span
						aria-hidden="true"
						className={cn(
							SWATCH,
							"border-foreground/30 bg-background border",
							current === null && ACTIVE_SWATCH
						)}
					/>
					<span className="min-w-0 truncate">Default</span>
				</button>
				{NAVBAR_COLOURS.map((colour) => {
					const active = current?.colour === colour.id;
					return (
						<button
							aria-pressed={active}
							className={OPTION}
							key={colour.id}
							onClick={() =>
								setNavbar({
									colour: colour.id,
									inverse: current?.inverse ?? false,
									shade,
								})
							}
							type="button"
						>
							<span
								aria-hidden="true"
								className={cn(SWATCH, active && ACTIVE_SWATCH)}
								style={{ backgroundColor: navbarHex(colour.id, shade) }}
							/>
							<span className="min-w-0 truncate">{colour.name}</span>
						</button>
					);
				})}
			</div>
			{current ? (
				<>
					<div className="space-y-2 pt-2">
						<p className="text-sm font-medium">Shade</p>
						{/* biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own box and legend layout into the row. */}
						<div
							aria-label="Shade"
							className="-mx-1.5 grid grid-cols-4 gap-1 sm:grid-cols-8"
							role="group"
						>
							{NAVBAR_SHADES.map((value) => {
								const active = value === current.shade;
								return (
									<button
										aria-label={`Shade ${value}`}
										aria-pressed={active}
										className="group/nav text-muted-foreground hover:bg-muted focus-visible:ring-ring aria-pressed:bg-muted aria-pressed:text-foreground flex flex-col items-center gap-1.5 rounded-2xl p-1.5 text-xs font-semibold tabular-nums transition-colors outline-none focus-visible:ring-2"
										key={value}
										onClick={() => pick({ shade: value })}
										type="button"
									>
										<span
											aria-hidden="true"
											className={cn(SWATCH, active && ACTIVE_SWATCH)}
											style={{
												backgroundColor: navbarHex(current.colour, value),
											}}
										/>
										{value}
									</button>
								);
							})}
						</div>
					</div>
					<SettingRow
						description="Keep the bar the page's own colour and paint its words and icons in this colour instead."
						label="Inverse"
					>
						<Switch
							aria-label="Inverse navigation bar"
							checked={current.inverse}
							onCheckedChange={(inverse) => pick({ inverse })}
						/>
					</SettingRow>
				</>
			) : null}
		</div>
	);
}
