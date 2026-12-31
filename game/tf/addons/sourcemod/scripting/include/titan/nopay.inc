// Idle servers pay nothing for play (titantf/titan#1728): no kill, assist, objective or round win
// there gives XP, credits, drops, or contract, quest and challenge progress, on players and on bots,
// AFK or not. This is the one rule for every plugin: ask TitanNoPay_Is, never read `sm_servertype`
// for it yourself. The API refuses the same by the server's tag (services/game/core/idle-server.ts).
// Still paid there: time played, strange weapon levels, `!giveall` and `!giveitems`. Bowling pins count for
// contracts, quests and challenges (#4916), but give no XP.
#if defined _titan_nopay_included
 #endinput
#endif
#define _titan_nopay_included

/** Pure: does play pay nothing with this `sm_servertype` and `titan_idle`? */
stock bool TitanNoPay_ServerType(const char[] type, bool idle)
{
	return idle || StrContains(type, "Idle", false) != -1 || StrContains(type, "Sandbox", false) != -1;
}

/** Does play pay nothing on this server now? */
stock bool TitanNoPay_Is()
{
	static ConVar idle;
	static ConVar serverType;
	if (idle == null)
	{
		idle = FindConVar("titan_idle");
	}
	if (serverType == null)
	{
		serverType = FindConVar("sm_servertype");
	}
	char type[64];
	if (serverType != null)
	{
		serverType.GetString(type, sizeof(type));
	}
	return TitanNoPay_ServerType(type, idle != null && idle.BoolValue);
}

/**
 * Pure: the law codes that still count there, for time played, for being there at the
 * New Year show (#1684), for what a player hands in, for opening the inventory (#2089)
 * and for a bowling pin (#4916): the alley is on the idle servers, and a pin only falls
 * in a match, with one ball for each turn.
 * The same list as IDLE_LAW_CODES of the API.
 */
stock bool TitanNoPay_CodeCounts(const char[] code)
{
	return StrEqual(code, "play_time") || StrEqual(code, "play_active") || StrEqual(code, "take_job") || strncmp(code, "finish_job", 10) == 0
		|| StrEqual(code, "complete_quest") || StrEqual(code, "place_bounty")
		|| StrEqual(code, "newyear_show") || StrEqual(code, "open_inventory") || StrEqual(code, "bowl_pin");
}

/**
 * Pure: can a goal with this law code go up there (#5948)? Also the pet tasks, PET_TASK_CODES
 * of the API: the website counts them, and no plugin sends them.
 */
stock bool TitanNoPay_GoalCounts(const char[] code)
{
	return TitanNoPay_CodeCounts(code) || strncmp(code, "pet_", 4) == 0;
}
