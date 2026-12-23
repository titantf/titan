// titan-cheats: where the codes come from and when they end.
// - the `store.use` result (`cheat`: key, kind, expiresAt) applies a new or
//   extended code at once, on this server;
// - the player section `cheats` (active personal codes) after a load, a
//   reload, a map change or another server's use;
// - the server section `cheats` at bootstrap (Shared_LoadSection);
// - one repeating timer (dies with the map) ends codes at their expiry.

/** Turn a personal code on until `until` (never shortens a running one). */
void State_SetPersonal(int client, int cheat, int until)
{
	if (until <= Cheats_Now())
	{
		return;
	}
	if (until > g_iPersonalUntil[client][cheat])
	{
		g_iPersonalUntil[client][cheat] = until;
	}
	Personal_Apply(client, cheat);
}

/** Player section `cheats`: `cheats.items.<i>.key` / `.expiresAt` (cached reads, never on hot paths). */
void State_LoadPersonal(int client)
{
	if (!g_bApi || !Cheats_IsHuman(client))
	{
		return;
	}
	int count = 0;
	if (!TitanAPI_GetInt(client, "cheats.items.length", count))
	{
		return;
	}
	char path[48], key[32];
	for (int i = 0; i < count && i < CHEAT_COUNT; i++)
	{
		FormatEx(path, sizeof(path), "cheats.items.%d.key", i);
		if (!TitanAPI_GetString(client, path, key, sizeof(key)))
		{
			continue;
		}
		int until = 0;
		FormatEx(path, sizeof(path), "cheats.items.%d.expiresAt", i);
		TitanAPI_GetInt(client, path, until);
		int cheat = Cheats_IndexOf(key);
		if (cheat != CHEAT_NONE && !g_bCheatShared[cheat])
		{
			State_SetPersonal(client, cheat, until);
		}
	}
}

/** `store.use` applied with a `cheat` object: switch it on now. */
void State_OnUseResult(const char[] steamId64, TitanEventStatus status, JSONObject result)
{
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null || !result.HasKey("cheat"))
	{
		return;
	}
	JSONObject cheatJson = view_as<JSONObject>(result.Get("cheat"));
	if (cheatJson == null)
	{
		return;
	}
	char key[32];
	cheatJson.GetString("key", key, sizeof(key));
	int until = cheatJson.GetInt("expiresAt");
	delete cheatJson;
	int cheat = Cheats_IndexOf(key);
	if (cheat == CHEAT_NONE)
	{
		return;
	}
	int client = g_bApi ? TitanAPI_FindClientBySteamId64(steamId64) : 0;
	if (g_bCheatShared[cheat])
	{
		if (until <= Cheats_Now())
		{
			return;
		}
		char by[MAX_NAME_LENGTH];
		if (client > 0 && IsClientInGame(client))
		{
			GetClientName(client, by, sizeof(by));
		}
		Shared_Start(cheat, until, by);
	}
	else if (Cheats_IsHuman(client))
	{
		State_SetPersonal(client, cheat, until);
	}
	else
	{
		return;
	}
	if (status == TitanEvent_Applied)
	{
		LogMessage("titan-cheats: %s used (%s), %d s left", key, g_bCheatShared[cheat] ? "shared" : "personal", until - Cheats_Now());
	}
}

void State_StartTimer()
{
	if (g_hTick == null)
	{
		g_hTick = CreateTimer(CHEAT_TICK, Timer_CheatTick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_CheatTick(Handle timer)
{
	int now = Cheats_Now();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client))
		{
			continue;
		}
		for (int i = 0; i < CHEAT_COUNT; i++)
		{
			int until = g_iPersonalUntil[client][i];
			if (until > 0 && until <= now)
			{
				g_iPersonalUntil[client][i] = 0;
				Personal_Remove(client, i);
				Titan_PrintPlain(client, "Your cheat code %s has worn off.", g_sCheatNames[i]);
			}
		}
	}
	if (g_iShared != CHEAT_NONE && g_iSharedUntil <= now)
	{
		Shared_End();
	}
	Personal_Tick();
	Shared_Tick();
	return Plugin_Continue;
}

/** Plugin end: every personal effect off and what the players had given back. */
void State_RemoveAllPersonal()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Cheats_IsHuman(client))
		{
			continue;
		}
		for (int i = 0; i < CHEAT_COUNT; i++)
		{
			if (g_iPersonalUntil[client][i] > 0)
			{
				g_iPersonalUntil[client][i] = 0;
				Personal_Remove(client, i);
			}
		}
	}
}
