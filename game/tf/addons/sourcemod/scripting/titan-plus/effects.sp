// titan-plus: who sees the lost-trail particles (legacy titan/effect.sp
// Hook_Effects). Hidden from viewers with `hideEffects`, from their owner in
// first person, and while the owner is dead or invisible. The viewer's
// settings are cached (no getter on the SetTransmit hot path).

bool g_bHideEffects[MAXPLAYERS + 1];

void Effects_LoadSettings(int client)
{
	if (!g_bApi || !Plus_IsHuman(client))
	{
		return;
	}
	int value = 0;
	g_bHideEffects[client] = TitanAPI_GetSetting(client, "hideEffects", value) && value != 0;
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

/**
 * The owner sees their own effects only with a third-person camera, read from the
 * player: titan-cosmetics' !tp / !fp (and the spawn restore of the `thirdPerson`
 * setting) set m_nForceTauntCam, taunts use the taunt camera. A cached copy of
 * the setting was used before; it was read once per connect and !tp / !fp do not
 * refresh it, so a player who turned third person on never saw their own lost
 * trails (the special point, an attribute drawn by the game, still showed).
 */
bool Effects_InThirdPerson(int client)
{
	return GetEntProp(client, Prop_Send, "m_nForceTauntCam") != 0 || TF2_IsPlayerInCondition(client, TFCond_Taunting);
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
	if (owner == viewer && !Effects_InThirdPerson(viewer))
	{
		return Plugin_Handled;
	}
	return g_bHideEffects[viewer] ? Plugin_Handled : Plugin_Continue;
}
