// Updates hub demo: the rows of the seeded blog posts, patch notes, staff
// events and calendar posts, written by the same sync the change streams and
// the backstop job run (rows have no write API). The Steam history is not
// part of the demo seed (it needs Steam); load it with
// `bun src/scripts/updates.ts import` or a handoff export with `seed`.
import { syncHypeRecords } from "../../../services/updates/hype-sync";
import type { Seeder } from "../context";

export async function seedUpdates(s: Seeder): Promise<void> {
	const result = await syncHypeRecords();
	s.log(
		`updates: ${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged`
	);
}
