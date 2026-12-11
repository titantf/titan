// titan-cosmetics: third / first person (legacy titan/misc/thirdperson.sp,
// §16 rows 14–15, and the spawn / zoom handling of titan/event.sp). The
// preference is the `thirdPerson` game setting (TitanAPI_SetSetting →
// `player.settings.set`); titan-players' settings menu runs these commands.

void ThirdPerson_Init()
{
	static const char third[][] = { "tp", "sm_tp", "sm_thirdperson" };
	static const char first[][] = { "fp", "sm_fp", "sm_firstperson" };
	for (int i = 0; i < sizeof(third); i++)
	{
		RegConsoleCmd(third[i], Command_Thirdperson, "Switch to third person");
	}
	for (int i = 0; i < sizeof(first); i++)
	{
		RegConsoleCmd(first[i], Command_Firstperson, "Switch to first person");
	}
}

void ThirdPerson_Set(int client, bool on)
{
	SetVariantInt(on ? 1 : 0);
	AcceptEntityInput(client, "SetForcedTauntCam");
}

public Action Command_Thirdperson(int client, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (IsPlayerAlive(client))
	{
		if (!GetEntProp(client, Prop_Send, "m_nForceTauntCam"))
		{
			Cosmetics_Reply(client, "Thirdperson On.");
		}
		ThirdPerson_Set(client, true);
	}
	g_bThirdPerson[client] = true;
	if (g_bApi)
	{
		TitanAPI_SetSetting(client, "thirdPerson", 1);
	}
	return Plugin_Handled;
}

public Action Command_Firstperson(int client, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (IsPlayerAlive(client))
	{
		if (GetEntProp(client, Prop_Send, "m_nForceTauntCam"))
		{
			Cosmetics_Reply(client, "Thirdperson Off.");
		}
		ThirdPerson_Set(client, false);
	}
	g_bThirdPerson[client] = false;
	if (g_bApi)
	{
		TitanAPI_SetSetting(client, "thirdPerson", 0);
	}
	return Plugin_Handled;
}

/** Legacy Event_PlayerSpawn: first person, then third person 0.2 s later (camera reset). */
void ThirdPerson_OnSpawn(int client)
{
	if (g_bThirdPerson[client] && GetEntProp(client, Prop_Send, "m_bInUpgradeZone") == 0)
	{
		CreateTimer(0.1, Timer_EnableFirstperson, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_EnableFirstperson(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Cosmetics_IsHuman(client) && IsPlayerAlive(client))
	{
		ThirdPerson_Set(client, false);
		CreateTimer(0.2, Timer_DisableFirstperson, userid, TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Stop;
}

public Action Timer_DisableFirstperson(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Cosmetics_IsHuman(client) && IsPlayerAlive(client))
	{
		ThirdPerson_Set(client, true);
	}
	return Plugin_Stop;
}

/** Scoped snipers see through the scope (legacy TF2_OnCondition* TFCond_Zoomed). */
void ThirdPerson_OnZoom(int client, bool zoomed)
{
	if (g_bThirdPerson[client])
	{
		ThirdPerson_Set(client, !zoomed);
	}
}
