// titan-seasonal: the pure part of the timed event effects (effects.sp, #381,
// #391, #392, #338): when an entry runs, where it does something and what
// players read about it. Included by titan-seasonal.sp before globals.sp and by
// tests/test-titan-seasonal.sp (tests/seasonal-effects.sp). Needs <sourcemod> first.

#define EFFECT_SUPPLY     "supply"
#define EFFECT_ALL_CRITS  "allCrits"
#define EFFECT_ARMAGEDDON "armageddon"
#define EFFECT_BOSS_FIGHT "bossFight"
#define EFFECT_ITEM_BOXES "itemBoxes"

/** From its first second up to, and without, its last. */
bool Effect_RunsAt(int startsAt, int endsAt, int now)
{
	return startsAt <= now && now < endsAt;
}

/** All crits and boss fights are for the Orange maps; the others work everywhere. */
bool Effect_OrangeOnly(const char[] kind)
{
	return StrEqual(kind, EFFECT_ALL_CRITS) || StrEqual(kind, EFFECT_BOSS_FIGHT);
}

/** More supplies and item boxes: nothing where none come (Idle and Sandbox servers, Dodgeball). */
bool Effect_LootOnly(const char[] kind)
{
	return StrEqual(kind, EFFECT_SUPPLY) || StrEqual(kind, EFFECT_ITEM_BOXES);
}

/** 200 is "2x", 150 is "1.5x". */
void Effect_Rate(int percent, char[] out, int maxlen)
{
	if (percent % 100 == 0)
	{
		Format(out, maxlen, "%dx", percent / 100);
		return;
	}
	Format(out, maxlen, "%.1fx", percent / 100.0);
}

/**
 * What it does, for the chat line of its start. False for a kind this plugin does not know.
 * `nukeHere`: a Nuke works in the mode of this server.
 */
bool Effect_What(const char[] kind, int percent, char[] out, int maxlen, bool nukeHere = true)
{
	char rate[16];
	Effect_Rate(percent, rate, sizeof(rate));
	if (StrEqual(kind, EFFECT_SUPPLY))
	{
		Format(out, maxlen, "supply drops, supply chests and item boxes come %s as often.", rate);
	}
	else if (StrEqual(kind, EFFECT_ITEM_BOXES))
	{
		Format(out, maxlen, "item boxes come %s as often.", rate);
	}
	else if (StrEqual(kind, EFFECT_ALL_CRITS))
	{
		strcopy(out, maxlen, "every hit is a critical hit!");
	}
	else if (StrEqual(kind, EFFECT_BOSS_FIGHT))
	{
		strcopy(out, maxlen, "a boss attacks every few minutes. Defeat it together for XP!");
	}
	else if (StrEqual(kind, EFFECT_ARMAGEDDON) && !nukeHere)
	{
		strcopy(out, maxlen, "every player gets a free Nuke. It does not work in this mode: keep it for a normal map or MvM.");
	}
	else if (StrEqual(kind, EFFECT_ARMAGEDDON))
	{
		// sm_consumables: titan-items/backpack.sp. Its Use button works without a slot (titan-consumables/slots.sp).
		strcopy(out, maxlen, "every player gets a free Nuke. Type !consumables, pick it, aim and press Use.");
	}
	else
	{
		return false;
	}
	return true;
}

/** What is back to normal, for the chat line of its end. */
void Effect_Over(const char[] kind, char[] out, int maxlen)
{
	if (StrEqual(kind, EFFECT_ALL_CRITS))
	{
		strcopy(out, maxlen, "critical hits are back to normal.");
	}
	else if (StrEqual(kind, EFFECT_BOSS_FIGHT))
	{
		strcopy(out, maxlen, "bosses are rare again.");
	}
	else if (StrEqual(kind, EFFECT_ARMAGEDDON))
	{
		strcopy(out, maxlen, "no more free Nukes, but you keep yours.");
	}
	else if (StrEqual(kind, EFFECT_ITEM_BOXES))
	{
		strcopy(out, maxlen, "item boxes come as often as before.");
	}
	else
	{
		strcopy(out, maxlen, "supplies come as often as before.");
	}
}
