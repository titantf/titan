// titan-effects: emotes (legacy titan/item/type/emote.sp, the emote parts of
// titan/item/function/event.sp and titan/external/idle.sp).
//
// An emote is an env_sprite parented to an invisible anchor over the player's
// head (emote_layout.sp), gone while they are hidden (#1446), only transmitted to players with the content pack. `em`/`emote` opens
// the slot menu (or `em <1-8>` uses a slot directly); "Random" picks one of the
// equipped emotes on every spawn. AFK players get the AFK sprite, and only
// while they are AFK: the rules are in emote_pure.sp.

int g_iEmoteAnchor[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
/** Sprite to show (kept across death/cloak, cleared by "Remove"). */
char g_sCurrentEmote[MAXPLAYERS + 1][PLATFORM_MAX_PATH];
bool g_bRandomEmote[MAXPLAYERS + 1];
/** Game time of the player's last seen action (damage, build, disguise, taunt, chat), -1 for none. */
float g_fEmoteActionAt[MAXPLAYERS + 1] = { -1.0, ... };
/** The live anchor carries the AFK sprite (the name above can be cleared while it still hangs there). */
bool g_bEmoteAfkDrawn[MAXPLAYERS + 1];

void Emote_Init()
{
	RegConsoleCmd("em", Command_Emotes, "Use or pick an equipped emote: em [1-8]");
	RegConsoleCmd("emote", Command_Emotes, "Use or pick an equipped emote: emote [1-8]");
	HookEvent("player_spawn", Event_EmoteSpawn);
	HookEvent("player_death", Event_EmoteDeath);
	HookEvent("player_hurt", Event_EmoteHurt);
	HookEvent("player_builtobject", Event_EmoteBuilt);
	CreateTimer(1.0, Timer_EmoteAfkSweep, _, TIMER_REPEAT);
	EmoteLayout_Init();
}

void Emote_OnClientPutInServer(int client)
{
	g_iEmoteAnchor[client] = INVALID_ENT_REFERENCE;
	g_sCurrentEmote[client][0] = '\0';
	g_bRandomEmote[client] = false;
	g_fEmoteActionAt[client] = -1.0;
	g_bEmoteAfkDrawn[client] = false;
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
		Titan_PanelTitle(panel, "Do you want to remove or randomize your emote?");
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
	// The AFK sprite is never restored as such: this check draws it again
	// 3 s after the spawn only if the player is still AFK then.
	CreateTimer(2.0, Timer_EmoteCheckAfk, userid, TIMER_FLAG_NO_MAPCHANGE);
	bool afkKept = Emote_HasAfk(client);
	if (afkKept)
	{
		// A respawn without a death (round restart, class change in the spawn
		// room) keeps the player entity and the sprite parented to it (#918).
		Emote_Remove(client, false);
		g_sCurrentEmote[client][0] = '\0';
	}
	char sprite[PLATFORM_MAX_PATH];
	if (g_bRandomEmote[client])
	{
		if (!Emote_PickRandom(client, sprite, sizeof(sprite)))
		{
			return;
		}
	}
	else if (EmotePure_RestoreOnSpawn(g_sCurrentEmote[client][0] != '\0', afkKept))
	{
		strcopy(sprite, sizeof(sprite), g_sCurrentEmote[client]);
	}
	else
	{
		return;
	}
	Emote_CreateLater(client, sprite, 1.0);
}

public void Event_EmoteHurt(Event event, const char[] name, bool dontBroadcast)
{
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (attacker != GetClientOfUserId(event.GetInt("userid")))
	{
		Emote_OnAction(attacker);
	}
}

public void Event_EmoteBuilt(Event event, const char[] name, bool dontBroadcast)
{
	Emote_OnAction(GetClientOfUserId(event.GetInt("userid")));
}

public void Event_EmoteDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Effects_IsHuman(client))
	{
		Emote_Remove(client, false);
	}
}

/** AFK by `!afk` or by the idle detector (include/titan/afk.inc). */
static bool Emote_IsIdle(int client)
{
	return EmotePure_IsAfk(TitanAfk_ManualFor(client) >= 0.0, TitanAfk_Is(client),
		!g_bIdleSystem || IdleSys_IsClientIdle(client));
}

/** The AFK sprite is drawn on the player, or remembered for the next spawn or uncloak. */
bool Emote_HasAfk(int client)
{
	return g_bEmoteAfkDrawn[client] || Emote_IsAfkSprite(g_sCurrentEmote[client]);
}

static float Emote_SinceAction(int client)
{
	float since = g_fEmoteActionAt[client] < 0.0 ? -1.0 : GetGameTime() - g_fEmoteActionAt[client];
	return EmotePure_SinceAction(TitanAfk_ManualFor(client) >= 0.0, since);
}

/** The rule every AFK sprite draw goes through (EmotePure_MayDraw). */
bool Emote_MayDraw(int client, const char[] sprite)
{
	return EmotePure_MayDraw(Emote_IsAfkSprite(sprite), Emote_IsIdle(client), Emote_SinceAction(client), EMOTE_AFK_GRACE);
}

/**
 * A seen action: the player is not AFK, whatever the idle detector says. After
 * `!afk` only a taunt or disguise (`present`) counts, and ends it for everyone.
 */
void Emote_OnAction(int client, bool present = false)
{
	if (!Effects_IsHuman(client))
	{
		return;
	}
	g_fEmoteActionAt[client] = GetGameTime();
	if (TitanAfk_ManualFor(client) >= 0.0)
	{
		if (present)
		{
			TitanAfk_Touch(client);
		}
		return;
	}
	if (Emote_HasAfk(client))
	{
		Emote_Remove(client, true);
	}
}

public Action Timer_EmoteCheckAfk(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Effects_IsHuman(client) && Emote_MayDraw(client, EMOTE_AFK_SPRITE))
	{
		Emote_CreateLater(client, EMOTE_AFK_SPRITE, 1.0);
	}
	return Plugin_Stop;
}

/** Safety sweep: clear the AFK sprite (drawn or kept) from anyone who isn't AFK. */
public Action Timer_EmoteAfkSweep(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Effects_IsHuman(client) && Emote_HasAfk(client)
			&& EmotePure_SweepClears(true, Emote_IsIdle(client), Emote_SinceAction(client), EMOTE_AFK_GRACE))
		{
			Emote_Remove(client, true);
		}
	}
	return Plugin_Continue;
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
	// Delayed spawn draws and uncloak restores land here too: an AFK sprite
	// for a player who is back is dropped, not drawn or kept.
	if (!Emote_MayDraw(client, sprite))
	{
		if (Emote_HasAfk(client))
		{
			Emote_Remove(client, true);
		}
		return;
	}
	if (g_iEmoteAnchor[client] != INVALID_ENT_REFERENCE)
	{
		Emote_Remove(client, false);
	}
	strcopy(g_sCurrentEmote[client], sizeof(g_sCurrentEmote[]), sprite);
	// Hidden: only remembered, Frame_EffectsUnhide draws it.
	if (Titan_IsHidden(client) || !Titan_CanSpawnEntity())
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
	DispatchKeyValueFloat(spriteEnt, "scale", Emote_Scale(sprite));
	DispatchKeyValue(spriteEnt, "rendermode", "1");
	DispatchKeyValue(spriteEnt, "rendercolor", "255 255 255");
	DispatchSpawn(spriteEnt);

	if (!Emote_IsAfkSprite(sprite))
	{
		SDKHook(spriteEnt, SDKHook_SetTransmit, Hook_VisibleToInstalled);
	}
	TeleportEntity(anchor, origin, NULL_VECTOR, NULL_VECTOR);
	TeleportEntity(spriteEnt, origin, NULL_VECTOR, NULL_VECTOR);
	Titan_SetParent(anchor, spriteEnt);
	AcceptEntityInput(anchor, "DisableMotion");
	AcceptEntityInput(anchor, "DisableShadow");

	Titan_SetParent(client, anchor);
	g_iEmoteAnchor[client] = EntIndexToEntRef(anchor);
	g_bEmoteAfkDrawn[client] = Emote_IsAfkSprite(sprite);
	EmoteLayout_Start(client, anchor, spriteEnt);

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
	g_bEmoteAfkDrawn[client] = false;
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

/** Hidden (cloaked, disguised...): take the sprite away but keep it for later. */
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
