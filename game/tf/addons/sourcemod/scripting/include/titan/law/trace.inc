// Law_Trace: says in the server log why a task counted an event or not, while
// `titan_law_trace` is 1 (titan-law creates it; 0 = off, the normal state).
// Part of the frozen law interface, included by <titan/law>.
#if defined _titan_law_trace_included
 #endinput
#endif
#define _titan_law_trace_included

stock bool Law_TraceOn()
{
	static ConVar cv;
	if (cv == null)
	{
		cv = FindConVar("titan_law_trace");
	}
	return cv != null && cv.BoolValue;
}

/** Log one verdict. Only the player's userid is written, no name or Steam ID. */
stock void Law_Trace(const char[] kind, const char[] task, const char[] code, int client, int amount, const char[] gamemode, LawMiss miss)
{
	char map[LAW_NAME_LEN];
	GetCurrentMap(map, sizeof(map));
	int index = -1;
	char classname[LAW_NAME_LEN];
	Law_UsedWeapon(client, index, classname, sizeof(classname));
	LogMessage("[trace] %s \"%s\" %s +%d #%d on %s [%s] with %s: %s%s", kind, task, code, amount, GetClientUserId(client),
		map, gamemode, classname, miss == LawMiss_None ? "counts" : "no, ", miss == LawMiss_None ? "" : g_sLawMiss[miss]);
}

/** Law_CompiledMatches for a task, with its verdict in the log while tracing is on. */
stock bool Law_TaskMatches(LawCompiledFilter f, const char[] kind, const char[] task, const char[] code, int client, int amount, int client2, int extra, const char[] gamemode)
{
	LawMiss miss = Law_WhyNot(f, client, client2, extra, gamemode);
	if (miss == LawMiss_None && f.maxDuration > 0 && !StrEqual(code, LAW_COMPLETE_MISSION))
	{
		miss = LawMiss_Duration; // the `extra` of any other code is not a duration
	}
	if (Law_TraceOn())
	{
		Law_Trace(kind, task, code, client, amount, gamemode, miss);
	}
	return miss == LawMiss_None;
}
