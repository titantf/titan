// slender-items-test.sp: the log of who is hit or dies. It checks nothing.

/** Who dies, and of what: a wrong check after it is easy to explain then. */
public void Event_Death(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (NumberOf(client) == 0)
	{
		return;
	}
	char weapon[32];
	event.GetString("weapon_logclassname", weapon, sizeof(weapon));
	float at[3];
	GetClientAbsOrigin(client, at);
	LogMessage("CTEST died %.1f: %N, attacker %d, weapon %s, damage type %d, custom %d, at %.0f %.0f %.0f", GetEngineTime() - g_flBase, client,
		GetClientOfUserId(event.GetInt("attacker")), weapon, event.GetInt("damagebits"), event.GetInt("customkill"), at[0], at[1], at[2]);
}

public void OnClientPutInServer(int client)
{
	SDKHook(client, SDKHook_OnTakeDamageAlive, OnHurt);
}

public Action OnHurt(int victim, int &attacker, int &inflictor, float &damage, int &type, int &weapon, float force[3], float at[3], int custom)
{
	if (NumberOf(victim) != 0 && damage >= float(GetClientHealth(victim)))
	{
		char what[64];
		if (inflictor > 0 && IsValidEntity(inflictor))
		{
			GetEntityClassname(inflictor, what, sizeof(what));
		}
		LogMessage("CTEST hit %.1f: %N, damage %.0f, type %d, custom %d, attacker %d, by %s", GetEngineTime() - g_flBase, victim, damage, type, custom,
			attacker, what);
	}
	return Plugin_Continue;
}

/** No boss may come out here: if one does, this says when, before it kills anybody. */
public void SF2_OnBossSpawn(int bossIndex)
{
	LogMessage("CTEST boss %d comes out %.1f, flags %d", bossIndex, GetEngineTime() - g_flBase, SF2_GetBossFlags(bossIndex));
}
