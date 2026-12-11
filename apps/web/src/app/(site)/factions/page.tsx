import { redirect } from "next/navigation";

/**
 * Player groups are called guilds on the site: the old factions list sends
 * players to the guild list.
 */
export default function FactionsPage() {
	redirect("/guilds");
}
