// titan-cosmetics: respawn effects (legacy titan/misc/respawn.sp, §16 row 2).
// A particle parented to the player for 7 s on spawn (at most once per 10 s,
// not on idle/sandbox servers). Four free effects; Titan+ effects and
// "Random" for Titan+. Saved with `cosmetics.set {kind:"respawnEffect"}`.

int g_iRespawnEffect[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
float g_flRespawnReadyAt[MAXPLAYERS + 1];

void Respawn_Init()
{
	RegConsoleCmd("sm_re", Command_RespawnEffects, "Pick your respawn effect");
}

void Respawn_OnMapStart()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_flRespawnReadyAt[client] = 0.0;
		g_iRespawnEffect[client] = INVALID_ENT_REFERENCE;
	}
}

public Action Command_RespawnEffects(int client, int args)
{
	if (Cosmetics_IsHuman(client))
	{
		Respawn_Menu(client, 0);
	}
	return Plugin_Handled;
}

void Respawn_Menu(int client, int position)
{
	Menu menu = new Menu(Menu_RespawnEffects);
	menu.SetTitle("Respawn Effects\n \n");
	char current[64];
	strcopy(current, sizeof(current), g_Cos[client].respawn);
	bool none = current[0] == '\0';
	menu.AddItem(":", none ? "Off ✓\n \nFree Effects" : "Off\n \nFree Effects", none ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	char label[128], info[128];
	int last = sizeof(g_sRespawnFree) - 1;
	for (int i = 0; i < sizeof(g_sRespawnFree); i++)
	{
		bool selected = StrEqual(current, g_sRespawnFree[i]);
		Format(label, sizeof(label), "%s%s%s", g_sRespawnFreeNames[i], selected ? " ✓" : "", i == last ? "\n \nTitan Plus Effects" : "");
		Format(info, sizeof(info), "%s:%s", g_sRespawnFree[i], g_sRespawnFreeNames[i]);
		menu.AddItem(info, label, selected ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	bool plus = g_Cos[client].plus;
	bool random = StrEqual(current, "Random");
	menu.AddItem("Random:Random", random ? "Random ✓" : "Random", (plus && !random) ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	for (int i = 0; i < sizeof(g_sRespawnPlus); i++)
	{
		bool selected = StrEqual(current, g_sRespawnPlus[i]);
		Format(label, sizeof(label), "%s%s", g_sRespawnPlusNames[i], selected ? " ✓" : "");
		Format(info, sizeof(info), "%s:%s", g_sRespawnPlus[i], g_sRespawnPlusNames[i]);
		menu.AddItem(info, label, (plus && !selected) ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = false;
	if (position > 0)
	{
		menu.DisplayAt(client, position, MENU_TIME_FOREVER);
	}
	else
	{
		menu.Display(client, MENU_TIME_FOREVER);
	}
}

public int Menu_RespawnEffects(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[128], parts[2][64];
		menu.GetItem(item, info, sizeof(info));
		ExplodeString(info, ":", parts, sizeof(parts), sizeof(parts[]));
		JSONObject payload = new JSONObject();
		payload.SetString("kind", "respawnEffect");
		payload.SetString("value", parts[0]);
		JSONObject patch = new JSONObject();
		patch.SetString("respawnEffect", parts[0]);
		bool ok = Cosmetics_Emit(client, payload, "cosmetics", patch);
		delete payload;
		delete patch;
		if (!ok)
		{
			Cosmetics_Reply(client, "Your respawn effect could not be saved right now.");
		}
		else
		{
			strcopy(g_Cos[client].respawn, sizeof(CosmeticsState::respawn), parts[0]);
			if (parts[0][0] == '\0')
			{
				Cosmetics_Reply(client, "Removed respawn effect.");
			}
			else
			{
				Cosmetics_Reply(client, "Updated respawn effect to \"%s\".", parts[1]);
			}
		}
		Respawn_Menu(client, menu.Selection);
	}
	return 0;
}

void Respawn_OnSpawn(int client)
{
	if (GetClientTeam(client) < 2 || Cosmetics_FarmMode())
	{
		return;
	}
	char particle[64];
	if (StrEqual(g_Cos[client].respawn, "Random"))
	{
		strcopy(particle, sizeof(particle), g_sRespawnPlus[GetRandomInt(0, sizeof(g_sRespawnPlus) - 1)]);
	}
	else
	{
		strcopy(particle, sizeof(particle), g_Cos[client].respawn);
	}
	if (GetGameTime() < g_flRespawnReadyAt[client])
	{
		return;
	}
	g_flRespawnReadyAt[client] = GetGameTime() + 10.0;
	Respawn_Remove(client);
	if (particle[0] == '\0' || !Titan_CanSpawnEntity())
	{
		return;
	}
	int entity = CreateEntityByName("info_particle_system");
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		LogError("titan-cosmetics: particle system failed to create (%s)", particle);
		return;
	}
	float pos[3];
	GetEntPropVector(client, Prop_Send, "m_vecOrigin", pos);
	DispatchKeyValueVector(entity, "origin", pos);
	DispatchKeyValue(entity, "effect_name", particle);
	AcceptEntityInput(entity, "start");
	DispatchSpawn(entity);
	ActivateEntity(entity);
	SetVariantString("!activator");
	AcceptEntityInput(entity, "SetParent", client, entity, 0);
	SetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity", client);
	Effects_SetFlags(entity);
	SDKHook(entity, SDKHook_SetTransmit, Hook_EffectTransmit);
	g_iRespawnEffect[client] = EntIndexToEntRef(entity);
	CreateTimer(7.0, Timer_RemoveRespawnEffect, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_RemoveRespawnEffect(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0)
	{
		Respawn_Remove(client);
	}
	return Plugin_Stop;
}

void Respawn_Remove(int client)
{
	int entity = EntRefToEntIndex(g_iRespawnEffect[client]);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		SDKUnhook(entity, SDKHook_SetTransmit, Hook_EffectTransmit);
		RemoveEntity(entity);
	}
	g_iRespawnEffect[client] = INVALID_ENT_REFERENCE;
}
