// titan-effects: emote sprays (legacy titan/item/type/spray.sp). The menu was
// only reachable through the "Item_EmoteSpray" consumable; titan-consumables
// opens it with TitanEffects_ShowSprayMenu, and `sprays` opens it directly.

#define SPRAY_DECAL_DIR "Titan2/Content/Items/emote/"

void Spray_Init()
{
	RegConsoleCmd("sprays", Command_Sprays, "Place one of your equipped sprays");
}

public Action Command_Sprays(int client, int args)
{
	if (Effects_IsHuman(client))
	{
		Spray_Menu(client);
	}
	return Plugin_Handled;
}

void Spray_Menu(int client)
{
	Panel panel = new Panel();
	bool alive = IsPlayerAlive(client);
	for (int i = 0; i < EFFECT_SLOTS; i++)
	{
		if (g_sSpray[client][i][0] != '\0')
		{
			panel.DrawItem(g_sSprayLabel[client][i], alive ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
		}
		else
		{
			panel.DrawItem("", ITEMDRAW_DISABLED);
		}
	}
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem("Sprays: Cancel", ITEMDRAW_CONTROL);
	panel.Send(client, Spray_MenuHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Spray_MenuHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action != MenuAction_Select || !Effects_IsHuman(client) || item < 1 || item > EFFECT_SLOTS)
	{
		return 0;
	}
	if (g_sSpray[client][item - 1][0] != '\0')
	{
		Spray_Place(client, g_sSpray[client][item - 1]);
	}
	else
	{
		PrintToChat(client, "%sYou do not have any items equipped in this slot.", C_RED);
	}
	return 0;
}

public bool Spray_TraceFilter(int entity, int mask, int client)
{
	return entity != client && (entity > MaxClients || entity == 0);
}

/** Legacy Client_Spray: world decal where the player aims + hologram sound. */
void Spray_Place(int client, const char[] itemFunction)
{
	if (!IsPlayerAlive(client) || !Voice_IsSafeName(itemFunction))
	{
		return;
	}
	float eyes[3];
	float angles[3];
	float pos[3];
	GetClientEyePosition(client, eyes);
	GetClientEyeAngles(client, angles);
	Handle trace = TR_TraceRayFilterEx(eyes, angles, MASK_ALL, RayType_Infinite, Spray_TraceFilter, client);
	bool hit = TR_DidHit(trace);
	if (hit)
	{
		TR_GetEndPosition(pos, trace);
	}
	delete trace;
	if (!hit)
	{
		return;
	}
	char decal[PLATFORM_MAX_PATH];
	Format(decal, sizeof(decal), "%s%s.vmt", SPRAY_DECAL_DIR, itemFunction);
	TE_Start("BSP Decal");
	TE_WriteVector("m_vecOrigin", pos);
	TE_WriteNum("m_nEntity", 0);
	TE_WriteNum("m_nIndex", PrecacheDecal(decal));
	TE_SendToAll();
	// Emitted twice on purpose (legacy: doubles the loudness of a quiet sample).
	EmitSoundToAll(SOUND_SPRAY, client, SNDCHAN_BODY, _, _, 1.0, 100);
	EmitSoundToAll(SOUND_SPRAY, client, SNDCHAN_BODY, _, _, 1.0, 100);
}
