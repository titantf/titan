import { LegalTable } from "@/components/core/legal-document";
import { loadMaWeaponBans, MA_WEAPON_BANS_REPO } from "@/lib/ma-weapon-bans";

/** The Machine Attacks weapon ban list with the reason for each (titantf/titan#1201). */
export async function MaWeaponBansTable() {
	const bans = await loadMaWeaponBans();
	return (
		<LegalTable
			head={["Weapon", "Class", "Why it is banned"]}
			rows={bans.map((b) => [
				<a
					className="font-medium text-foreground underline-offset-4 hover:underline"
					href={b.source}
					key="name"
					rel="noopener"
				>
					{b.name}
				</a>,
				b.playerClass,
				b.reason,
			])}
		/>
	);
}

/** Below a Machine Attacks server's page: what is banned there and why. */
export function MaWeaponBansSection() {
	return (
		<section
			aria-labelledby="ma-weapon-bans"
			className="mt-8 rounded-2xl bg-card p-4 sm:p-6"
		>
			<h2 className="font-semibold text-lg" id="ma-weapon-bans">
				Banned weapons on Machine Attacks
			</h2>
			<p className="mt-1 text-muted-foreground text-sm">
				Their upgrades crash the server or other players. Spawn with one and you
				get the class's stock weapon instead. In game, type{" "}
				<code>!weaponbans</code> for this list.
			</p>
			<MaWeaponBansTable />
			<p className="text-muted-foreground text-xs">
				The list and its plugin are public in{" "}
				<a className="underline" href={MA_WEAPON_BANS_REPO} rel="noopener">
					titantf/Machine-Attacks
				</a>
				.
			</p>
		</section>
	);
}
