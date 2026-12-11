/**
 * Titan Farm for a visitor who is not signed in: the same land, the empty
 * crate bed with its props, and TF2's wooden sign by the bed asking them to
 * sign in with Steam. A server component, so the scene is in the first HTML.
 * It follows the site's `dark` class for day or night (no data-theme), like
 * the loading plate.
 */
import "./farm-land.css";
import "./farm.css";
import "./farm-hud.css";
import "./farm-gate.css";

import { PAGE_FLUSH } from "@/components/site/page-header";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { PlotArt } from "./farm-art-land";
import { FarmArtDefs } from "./farm-art-parts";
import { FarmLand, FarmProps } from "./farm-art-tf2";
import { FARM_PAGE } from "./farm-page";

export function FarmSignedOut({ callbackURL }: { callbackURL: string }) {
	return (
		<div className={FARM_PAGE} data-shell-wide="" {...PAGE_FLUSH}>
			<section aria-label="Titan Farm" className="tf-scene md:rounded-2xl">
				<FarmArtDefs />
				<FarmLand />
				<header className="tf-hud">
					<div className="tf-name">
						<h1 className="tf-name-title font-display font-extrabold uppercase">
							Titan Farm
						</h1>
					</div>
				</header>
				<div className="tf-field tf-gate-field">
					<div className="tf-gate">
						<p className="tf-gate-title font-display font-extrabold uppercase">
							This plot is free
						</p>
						<p className="tf-gate-copy">
							Sign in with Steam to plant a seed. Your tank fills with drips
							while you are away, and every harvest pays credits and XP.
						</p>
						<SteamSignInButton
							callbackURL={callbackURL}
							className="tf-gate-button"
							size="default"
						/>
					</div>
					<div className="tf-bed">
						<FarmProps />
						<div className="tf-plot">
							<PlotArt planted={false} />
						</div>
					</div>
				</div>
			</section>
		</div>
	);
}
