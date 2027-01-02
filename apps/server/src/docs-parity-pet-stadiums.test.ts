// The page about pet stadiums (economy/pet-stadiums.mdx) quotes the limits, the
// waits and the pay: each number on it is compared with the constant the server
// counts with. Pure: no database.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STADIUM_PLAY } from "@hype/contracts/pets/stadium-play";
import {
	STADIUM,
	STADIUM_PAY,
	stadiumStrengthPct,
} from "@hype/contracts/pets/stadiums";

const page = readFileSync(
	join(import.meta.dir, "../../fumadocs/content/docs/economy/pet-stadiums.mdx"),
	"utf8"
)
	.replaceAll("\r\n", "\n")
	.replaceAll("\n", " ");

const row = (...cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
const credits = (cents: number) => `$${(cents / 100).toFixed(2)} credits`;

test("the page says what the server does", () => {
	for (const line of [
		`up to **${STADIUM.challengePets} pets**`,
		`needs **${STADIUM.foodToEnter}% food**`,
		row(
			"Pets in one stadium",
			STADIUM.soloPets,
			`${STADIUM.guildPets}, each of another member`
		),
		row("Stadiums at a time", STADIUM.soloStadiums, STADIUM.guildStadiums),
		`uses up **${STADIUM.foodPerFight}% food**`,
		`fights at **${stadiumStrengthPct(0)}%**`,
		`safe for **${STADIUM.protectedMinutes} minutes**`,
		`come back after **${STADIUM.barredHours} hours**`,
		row("The first", credits(STADIUM_PAY.first)),
		row("Each one after it", `${credits(STADIUM_PAY.more)} more`),
		row("At most", `${credits(STADIUM_PAY.most)} an hour`),
		`up to **${credits(STADIUM.dayCents)} a day**`,
		`earns **${STADIUM.dayMapPay} times** as much`,
		`**1% food every ${STADIUM.foodMinutes} minutes**`,
		`after **${STADIUM.maxDays} days**`,
		`**${STADIUM_PLAY.xpPct}% more XP**`,
		`**1% food for every ${STADIUM_PLAY.feedMinutes} minutes**`,
	]) {
		expect(page).toContain(line);
	}
});
