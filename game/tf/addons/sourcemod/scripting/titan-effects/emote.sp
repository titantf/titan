// titan-effects: emotes (legacy titan/item/type/emote.sp, the emote parts of
// titan/item/function/event.sp and titan/external/idle.sp).
//
// An emote is an env_sprite parented to an invisible anchor on the player's
// head, only transmitted to players with the content pack. `em`/`emote` opens
// the slot menu (or `em <1-8>` uses a slot directly); "Random" picks one of the
// equipped emotes on every spawn. AFK players get the AFK sprite.

#define EMOTE_OFFSET 100.0

int g_iEmoteAnchor[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
/** Sprite to show (kept across death/cloak, cleared by "Remove"). */
char g_sCurrentEmote[MAXPLAYERS + 1][PLATFORM_MAX_PATH];
bool g_bRandomEmote[MAXPLAYERS + 1];

void Emote_Init()
{
	RegConsoleCmd("em", Command_Emotes, "Use or pick an equipped emote: em [1-8]");
	RegConsoleCmd("emote", Command_Emotes, "Use or pick an equipped emote: emote [1-8]");
	HookEvent("player_spawn", Event_EmoteSpawn);
	HookEvent("player_death", Event_EmoteDeath);
}

void Emote_OnClientPutInServer(int client)
{
	g_iEmoteAnchor[client] = INVALID_ENT_REFERENCE;
	g_sCurrentEmote[client][0] = '\0';
	g_bRandomEmote[client] = false;
}

static void Emote_SpritePath(const char[] itemFunction, char[] out, int maxlen)
{
	Format(out, maxlen, "%s%s.vmt", EMOTE_SPRITE_DIR, itemFunction);
}

/** Show an equipped emote now (or on the next spawn). Legacy Client_Emote. */
bool Emote_Use(int client, const char[] itemFunction)
{
	if (!Voice_IsSafeName(itemFunction))
	{
		return false;
	}
	if (g_iEmoteAnchor[client] != INVALID_ENT_REFERENCE)
	{
		Emote_Remove(client, true);
	}
	char sprite[PLATFORM_MAX_PATH];
	Emote_SpritePath(itemFunction, sprite, sizeof(sprite));
	if (IsPlayerAlive(client))
	{
		Emote_Create(client, sprite);
	}
	else
	{
		strcopy(g_sCurrentEmote[client], sizeof(g_sCurrentEmote[]), sprite);
		PrintToChat(client, "%sYou will be equipped with this emote the next time you spawn.", C_WHITE);
	}
	return true;
}

public Action Command_Emotes(int client, int args)
{
	if (!Effects_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args > 0)
	{
		char arg[8];
		GetCmdArg(1, arg, sizeof(arg));
		int slot = StringToInt(arg);
		if (slot >= 1 && slot <= EFFECT_SLOTS && g_sEmote[client][slot - 1][0] != '\0')
		{
			Emote_Use(client, g_sEmote[client][slot - 1]);
		}
		else if (slot < 1 || slot > EFFECT_SLOTS)
		{
			PrintToChat(client, "%s Please use a number from 1 to 8 to indicate the emote slot you want to use.", CHAT_TAG);
		}
		return Plugin_Handled;
	}
	Emote_Menu(client);
	return Plugin_Handled;
}

void Emote_Menu(int client)
{
	Panel panel = new Panel();
	bool alive = IsPlayerAlive(client);
	for (int i = 0; i < EFFECT_SLOTS; i++)
	{
		if (g_sEmote[client][i][0] != '\0')
		{
			panel.DrawItem(g_sEmoteLabel[client][i], alive ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
		}
		else
		{
			panel.DrawItem("", ITEMDRAW_DISABLED);
		}
	}
	panel.DrawItem("Random/Remove", alive ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	panel.DrawItem("Emotes: Cancel", ITEMDRAW_CONTROL);
	panel.Send(client, Emote_MenuHandler, 5);
	delete panel;
}

public int Emote_MenuHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action != MenuAction_Select || !Effects_IsHuman(client))
	{
		return 0;
	}
	if (item >= 1 && item <= EFFECT_SLOTS)
	{
		if (g_sEmote[client][item - 1][0] != '\0')
		{
			Emote_Use(client, g_sEmote[client][item - 1]);
		}
		else
		{
			PrintToChat(client, "%sYou do not have any items equipped in this slot.", C_RED);
		}
		g_bRandomEmote[client] = false;
		Emote_Menu(client);
	}
	else if (item == EFFECT_SLOTS + 1)
	{
		Panel panel = new Panel();
		panel.SetTitle("Do you want to remove or randomize your emote?");
		panel.DrawItem("Random");
		panel.DrawItem("Remove");
		panel.Send(client, Emote_RandomOrRemoveHandler, MENU_TIME_FOREVER);
		delete panel;
	}
	return 0;
}

public int Emote_RandomOrRemoveHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action != MenuAction_Select || !Effects_IsHuman(client))
	{
		return 0;
	}
	if (item == 1)
	{
		PrintToChat(client, "%s Your emote is now randomized each time you spawn.", CHAT_TAG);
		g_bRandomEmote[client] = true;
	}
	else
	{
		PrintToChat(client, "%s Emote removed.", CHAT_TAG);
		Emote_Remove(client, true);
	}
	Emote_Menu(client);
	return 0;
}

/** A random equipped emote (legacy random-on-spawn). */
static bool Emote_PickRandom(int client, char[] out, int maxlen)
{
	int slots[EFFECT_SLOTS];
	int count = 0;
	for (int i = 0; i < EFFECT_SLOTS; i++)
	{
		if (g_sEmote[client][i][0] != '\0')
		{
			slots[count++] = i;
		}
	}
	if (count == 0)
	{
		return false;
	}
	Emote_SpritePath(g_sEmote[client][slots[GetRandomInt(0, count - 1)]], out, maxlen);
	return true;
}

public void Event_EmoteSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int userid = event.GetInt("userid");
	int client = GetClientOfUserId(userid);
	if (!Effects_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (!Emote_IsIdle(client))
	{
		CreateTimer(2.0, Timer_EmoteCheckAfk, userid, TIMER_FLAG_NO_MAPCHANGE);
	}
	char sprite[PLATFORM_MAX_PATH];
	if (g_bRandomEmote[client])
	{
		if (!Emote_PickRandom(client, sprite, sizeof(sprite)))
		{
			return;
		}
	}
	else if (g_sCurrentEmote[client][0] != '\0')
	{
		strcopy(sprite, sizeof(sprite), g_sCurrentEmote[client]);
	}
	else
	{
		return;
	}
	Emote_CreateLater(client, sprite, 1.0);
}

public void Event_EmoteDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Effects_IsHuman(client))
	{
		Emote_Remove(client, false);
	}
}

static bool Emote_IsIdle(int client)
{
	return g_bIdleSystem && IdleSys_IsClientIdle(client);
}

public Action Timer_EmoteCheckAfk(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Effects_IsHuman(client) && Emote_IsIdle(client))
	{
		Emote_CreateLater(client, EMOTE_AFK_SPRITE, 1.0);
	}
	return Plugin_Stop;
}

static void Emote_CreateLater(int client, const char[] sprite, float delay)
{
	DataPack pack;
	CreateDataTimer(delay, Timer_CreateEmote, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteString(sprite);
}

public Action Timer_CreateEmote(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	char sprite[PLATFORM_MAX_PATH];
	pack.ReadString(sprite, sizeof(sprite));
	if (Effects_IsHuman(client))
	{
		Emote_Create(client, sprite);
	}
	return Plugin_Stop;
}

/** Legacy Store_CreateEmote: anchor on the head + sprite + spawn particle. */
void Emote_Create(int client, const char[] sprite)
{
	if (!Effects_IsHuman(client) || !IsPlayerAlive(client) || Effects_IsGhost(client))
	{
		return;
	}
	if (g_iEmoteAnchor[client] != INVALID_ENT_REFERENCE)
	{
		Emote_Remove(client, false);
	}
	strcopy(g_sCurrentEmote[client], sizeof(g_sCurrentEmote[]), sprite);
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int spriteEnt = CreateEntityByName("env_sprite");
	if (!Titan_IsValidEnt(spriteEnt))
	{
		return;
	}
	int anchor = CreateEntityByName("prop_physics_override");
	if (!Titan_IsValidEnt(anchor))
	{
		RemoveEntity(spriteEnt);
		return;
	}
	float origin[3];
	GetClientAbsOrigin(client, origin);
	if (!IsModelPrecached(sprite))
	{
		PrecacheModel(sprite);
	}

	char targetName[32];
	Format(targetName, sizeof(targetName), "titan_anc%d", anchor);
	DispatchKeyValue(anchor, "targetname", targetName);
	SetEntityMoveType(anchor, MOVETYPE_NOCLIP);
	SetEntityModel(anchor, EMOTE_DUMMY_MODEL);
	SetEntityRenderMode(anchor, RENDER_TRANSCOLOR);
	SetEntityRenderColor(anchor, 0, 0, 0, 0);
	DispatchSpawn(anchor);

	Format(targetName, sizeof(targetName), "titan_spr%d", spriteEnt);
	DispatchKeyValue(spriteEnt, "targetname", targetName);
	DispatchKeyValue(spriteEnt, "model", sprite);
	DispatchKeyValue(spriteEnt, "framerate", "30");
	DispatchKeyValue(spriteEnt, "spawnflags", "1");
	DispatchKeyValue(spriteEnt, "scale", "0.1");
	DispatchKeyValue(spriteEnt, "rendermode", "1");
	DispatchKeyValue(spriteEnt, "rendercolor", "255 255 255");
	DispatchSpawn(spriteEnt);

	if (!StrEqual(sprite, EMOTE_AFK_SPRITE))
	{
		SDKHook(spriteEnt, SDKHook_SetTransmit, Hook_VisibleToInstalled);
	}
	TeleportEntity(anchor, origin, NULL_VECTOR, NULL_VECTOR);
	TeleportEntity(spriteEnt, origin, NULL_VECTOR, NULL_VECTOR);
	Titan_SetParent(anchor, spriteEnt);
	AcceptEntityInput(anchor, "DisableMotion");
	AcceptEntityInput(anchor, "DisableShadow");

	float offset[3];
	offset[2] = EMOTE_OFFSET;
	Titan_SetParent(client, anchor, "head", offset);
	g_iEmoteAnchor[client] = EntIndexToEntRef(anchor);

	Emote_Particle(client, origin, "ExplosionCore_sapperdestroyed");
}

static void Emote_Particle(int client, const float origin[3], const char[] effect)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int particle = CreateEntityByName("info_particle_system");
	if (!Titan_IsValidEnt(particle))
	{
		return;
	}
	DispatchKeyValue(particle, "effect_name", effect);
	DispatchSpawn(particle);
	ActivateEntity(particle);
	AcceptEntityInput(particle, "Start");
	TeleportEntity(particle, origin, NULL_VECTOR, NULL_VECTOR);
	float offset[3];
	offset[2] = 25.0;
	Titan_SetParent(client, particle, "head", offset);
	Titan_KillEntityIn(particle, 3.0);
}

/** Legacy Store_RemoveEmote: `discard` also forgets the emote (with a puff). */
void Emote_Remove(int client, bool discard)
{
	int anchor = EntRefToEntIndex(g_iEmoteAnchor[client]);
	g_iEmoteAnchor[client] = INVALID_ENT_REFERENCE;
	if (discard)
	{
		g_sCurrentEmote[client][0] = '\0';
	}
	if (anchor <= MaxClients || !IsValidEntity(anchor))
	{
		return;
	}
	if (discard && IsClientInGame(client) && IsPlayerAlive(client))
	{
		float origin[3];
		GetClientAbsOrigin(client, origin);
		Emote_Particle(client, origin, "ExplosionCore_MidAir");
	}
	AcceptEntityInput(anchor, "KillHierarchy");
}

/** Cloaked: hide the sprite but keep it for later. */
void Emote_Hide(int client)
{
	Emote_Remove(client, false);
}

void Emote_Show(int client)
{
	if (g_sCurrentEmote[client][0] != '\0')
	{
		char sprite[PLATFORM_MAX_PATH];
		strcopy(sprite, sizeof(sprite), g_sCurrentEmote[client]);
		Emote_Create(client, sprite);
	}
}

/* AFK sprite (legacy titan/external/idle.sp; the AFK name tag itself is titan-players'). */

public void IdleSys_OnClientIdle(int client)
{
	if (Effects_IsHuman(client))
	{
		Emote_Remove(client, true);
		Emote_Create(client, EMOTE_AFK_SPRITE);
	}
}

public void IdleSys_OnClientReturn(int client, int time)
{
	if (Effects_IsHuman(client))
	{
		Emote_Remove(client, true);
	}
}
