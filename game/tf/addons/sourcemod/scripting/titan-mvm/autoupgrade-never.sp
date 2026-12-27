// titan-mvm auto-upgrade: what is never bought on its own (titantf/titan#1693). Used by autoupgrade-steps.sp,
// autoupgrade-rest.sp and autoupgrade-order.sp.
// Pure rules, so tests/test-titan-mvm-autoupgrade.sp includes this file on its own, after
// autoupgrade-lists.sp. Needs <sourcemod>.
//
// These do nothing against robots, make the weapon or the player worse, or cost cash that every guide puts
// elsewhere. The reason of each, with the sources: apps/fumadocs/content/docs/servers/mvm-upgrades.mdx.
// A player who wants one picks it in !upgradeorder or on the website, or buys it at the station.
// scripts/game/mvm-upgrades.test.ts fails when one of them is in a class plan.
//
// One upgrade per line: "<class|any> <slot> <upgrade attribute>". It is left out for every item of the
// class; the slot is the one a player's own pick goes to.

/** Never, on every list. */
stock const char s_AutoNever[][] =
{
	"any player increased jump height",
	"any player increased air control",
	"any player gesture speed increase",
	"scout player increase player capture value",
	"soldier primary projectile spread angle penalty",
	"soldier primary self dmg push force increased",
	"pyro primary airblast pushback scale",
	"pyro primary reveal disguised victim on hit",
	"demoman primary self dmg push force increased",
	"demoman primary fuse bonus",
	"heavy primary generate rage on damage",
	// These two do nothing: TF2 multiplies the first by 0, and no code of TF2 reads the second.
	"heavy player spunup_push_force_immunity",
	"medic player preserve ubercharge",
	"spy player disguise no burn"
};

/** Never on TF2's own list. The Machine Attacks lists sell them stronger: bought there after the plan. */
stock const char s_AutoNeverStock[][] =
{
	"pyro primary weapon burn dmg increased",
	"pyro primary weapon burn time increased",
	"engineer player metal regen",
	"engineer pda engy disposable sentries"
};

/** True when auto-upgrade leaves the upgrade out for a class. `stockList` is false on the Machine Attacks lists. */
bool AutoNever_Is(int class, const char[] attr, bool stockList)
{
	return AutoNever_In(s_AutoNever, sizeof(s_AutoNever), class, attr)
		|| (stockList && AutoNever_In(s_AutoNeverStock, sizeof(s_AutoNeverStock), class, attr));
}

bool AutoNever_In(const char[][] lines, int count, int class, const char[] attr)
{
	char word[16];
	for (int i = 0; i < count; i++)
	{
		int pos = BreakString(lines[i], word, sizeof(word));
		if (!StrEqual(word, "any") && !StrEqual(word, g_AutoClassNames[class]))
		{
			continue;
		}
		pos += BreakString(lines[i][pos], word, sizeof(word));
		if (StrEqual(lines[i][pos], attr, false))
		{
			return true;
		}
	}
	return false;
}
