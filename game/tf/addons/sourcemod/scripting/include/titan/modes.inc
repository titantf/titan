// titan-modes interface (titantf/titan#669): which game mode runs on this map,
// and a way for a mode's plugin to report a contract objective itself.
// Implemented by titan-modes from configs/titan/modes/<mode>.ini (_sets.ini
// there explains the format). Always optional: check
// LibraryExists("titan-modes") before you call a native.
#if defined _titan_modes_included
 #endinput
#endif
#define _titan_modes_included

/** File name of the running mode without .ini ("dodgeball"). False when none was detected. */
native bool TitanMode_GetId(char[] buffer, int maxlen);

/** Is `id` ("dodgeball") the running mode? */
native bool TitanMode_Is(const char[] id);

/** Does the running mode list this set of objectives ("lastlife") in its [track] section? */
native bool TitanMode_HasSet(const char[] set);

/**
 * The game mode names law filters compare against: `sm_servertype` and the name
 * of the detected mode as "MvM x1000|MvM" (Law_GamemodeRuleMatches tries each),
 * one name when they are the same or one is missing. "VS Saxton Hale" is in
 * front where Freak Fortress runs a vsh_ map (#5180). Use 128 cells.
 */
native void TitanMode_GetGamemode(char[] buffer, int maxlen);

/**
 * Count an objective for a player, for a mode whose events cannot say it.
 * `objective` is an [objective <code>] of the running mode's ini file; any other
 * code is refused. Bots and idle players are refused too.
 *
 * @param client      Player who gets the progress.
 * @param objective   Code of the objective ("ff2_boss_damage").
 * @param amount      Points (above 0).
 * @param client2     The other player (victim, target) or 0.
 * @return            True when it was counted.
 */
native bool TitanMode_Report(int client, const char[] objective, int amount = 1, int client2 = 0);

/** The detected mode changed. `id` is "" without a mode; `gamemode` as in TitanMode_GetGamemode. */
forward void TitanMode_OnChanged(const char[] id, const char[] gamemode);

/** The game mode name with or without titan-modes: the native, else `sm_servertype`. */
stock void TitanMode_ReadGamemode(char[] buffer, int maxlen)
{
	buffer[0] = '\0';
	if (GetFeatureStatus(FeatureType_Native, "TitanMode_GetGamemode") == FeatureStatus_Available)
	{
		TitanMode_GetGamemode(buffer, maxlen);
		return;
	}
	ConVar cv = FindConVar("sm_servertype");
	if (cv != null)
	{
		cv.GetString(buffer, maxlen);
	}
}

public SharedPlugin __pl_titan_modes = { name = "titan-modes", file = "titan-modes.smx", required = 0, };

public void __pl_titan_modes_SetNTVOptional()
{
	MarkNativeAsOptional("TitanMode_GetId");
	MarkNativeAsOptional("TitanMode_Is");
	MarkNativeAsOptional("TitanMode_HasSet");
	MarkNativeAsOptional("TitanMode_GetGamemode");
	MarkNativeAsOptional("TitanMode_Report");
}
