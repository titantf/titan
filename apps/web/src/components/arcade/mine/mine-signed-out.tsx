/**
 * Australium Mine for a visitor who is not signed in: the same mine with its
 * rock, and what the game is. A server component, so the scene is in the
 * first HTML.
 */
import "./mine.css";
import "./mine-rock.css";
import "./mine-panel.css";

import { MINE_HELPERS, MINE_RULES } from "@hype/contracts/mine-rules";
import { PAGE_FLUSH } from "@/components/site/page-header";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { MineArt, MineLand, RockArt } from "./mine-art";
import { MINE_PAGE } from "./mine-page";

export function MineSignedOut({ callbackURL }: { callbackURL: string }) {
	return (
		<div className={MINE_PAGE} data-shell-wide="" {...PAGE_FLUSH}>
			<section aria-label="Australium Mine" className="mn-scene md:rounded-2xl">
				<div className="mn-grid">
					<div className="mn-stage">
						<MineLand />
						<header className="mn-top">
							<div className="mn-name">
								<h1 className="font-display font-extrabold uppercase">
									Australium Mine
								</h1>
							</div>
						</header>
						<div className="mn-yard">
							<div className="mn-rock-place">
								<span className="mn-rock-body">
									<RockArt className="mn-rock-art" stage={3} />
								</span>
							</div>
						</div>
					</div>
					<div className="mn-panel mn-gate">
						<p className="mn-gate-title font-display font-extrabold uppercase">
							There is gold in this rock
						</p>
						<p>
							Hit it for ore. Your ore buys helpers that dig up to{" "}
							{MINE_RULES.idleHours} hours while you are away, and gold bars pay
							credits and XP.
						</p>
						<SteamSignInButton
							callbackURL={callbackURL}
							className="mn-gate-button"
							size="lg"
						/>
						<ul className="mn-gate-crew">
							{MINE_HELPERS.map(({ id, name }) => (
								<li key={id}>
									<MineArt of={id} />
									{name}
								</li>
							))}
						</ul>
					</div>
				</div>
			</section>
		</div>
	);
}
