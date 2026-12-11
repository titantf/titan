// titan-plus: who sees the lost-trail particles (legacy titan/effect.sp
// Hook_Effects). Hidden from viewers with `hideEffects`, from their owner in
// first person, and while the owner is dead or invisible. The viewer's
// settings are cached (no getter on the SetTransmit hot path).

bool g_bHideEffects[MAXPLAYERS + 1];
bool g_bThirdPerson[MAXPLAYERS + 1];

void Effects_LoadSettings(int client)
{
	if (!g_bApi || !Plus_IsHuman(client))
	{
		return;
	}
	int value = 0;
	g_bHideEffects[client] = TitanAPI_GetSetting(client, "hideEffects", value) && value != 0;
	value = 0;
	g_bThirdPerson[client] = TitanAPI_GetSetting(client, "thirdPerson", value) && value != 0;
}

/** Legacy SetFlags: let the SetTransmit hook decide (drop FL_EDICT_ALWAYS). */
void Effects_SetFlags(int edict)
{
	int flags = GetEdictFlags(edict);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(edict, flags ^ FL_EDICT_ALWAYS);
	}
}

public Action Hook_EffectTransmit(int entity, int viewer)
{
	Effects_SetFlags(entity);
	if (viewer <= 0 || viewer > MaxClients || !IsClientInGame(viewer) || IsFakeClient(viewer))
	{
		return Plugin_Handled;
	}
	int owner = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	if (owner <= 0 || owner > MaxClients || !IsClientInGame(owner) || IsFakeClient(owner) || !IsPlayerAlive(owner)
		|| TF2_IsPlayerInCondition(owner, TFCond_Cloaked) || TF2_IsPlayerInCondition(owner, TFCond_Stealthed))
	{
		return Plugin_Handled;
	}
	if (owner == viewer && !g_bThirdPerson[viewer])
	{
		return Plugin_Handled;
	}
	return g_bHideEffects[viewer] ? Plugin_Handled : Plugin_Continue;
}
