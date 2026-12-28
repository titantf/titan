// titan-legends: a robot of the wave becomes the legend. Once per wave window
// (LEGENDS_WAVE_DELAY after it opened), the next bot of the robots' side
// (Legends_RobotTeam: BLU, or RED while the humans play BLU on Attack on
// Teufort) that spawns is promoted; in a mission of one wave, again each time
// the last legend has been gone titan_legends_single_wave_interval seconds
// (#910, shorter with more humans: scale.sp), one at a time and never the same
// legend twice in a row (Legends_PickIndex). A legend is promoted with: the
// legend's class, its weapons and cosmetics by defindex (tf_econ_data names
// the entity; items without a defindex were skipped by the poll), the giant
// robot model at 1.9x (1.75x where that does not fit), the legend's robot
// health for the humans and the mode (scale.sp, #1052), its name in chat, over
// its head and on the scoreboard, and a tank-wave sound. On a normal server
// neutral.sp brings its own bot and calls Spawn_Promote (#862).

// tf_econ_data (vendored, enabled; no include in the repo): declared here,
// optional (AskPluginLoad2). Without it the legend keeps the bot's weapons.
native bool TF2Econ_GetItemClassName(int defindex, char[] buffer, int maxlen);
native int TF2Econ_GetItemLoadoutSlot(int defindex, TFClassType playerClass);
native bool TF2Econ_TranslateWeaponEntForClass(char[] buffer, int maxlen, TFClassType playerClass);

/** Where each legend stood and for how many power ticks (Spawn_SizeTick, #862). */
static float s_fLastPos[MAX_LEGENDS_ACTIVE][3];
static int s_iStillTicks[MAX_LEGENDS_ACTIVE];

#define LEGENDS_TAG_SIZE 7.5 // the name over a player of normal size: about 14 over a 1.9x legend
static float s_fTagScale[MAX_LEGENDS_ACTIVE]; // the size the name was last placed for

void Spawn_MarkOptional()
{
	MarkNativeAsOptional("TF2Econ_GetItemClassName");
	MarkNativeAsOptional("TF2Econ_GetItemLoadoutSlot");
	MarkNativeAsOptional("TF2Econ_TranslateWeaponEntForClass");
}

/** The wave legend of this window that is still out, or 0 (#1080: eggs and admins may add more). */
static int Spawn_WaveLegendOut()
{
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		if (g_iBoss[slot] != 0 && Legends_OriginIsWave(g_iBossOrigin[slot]))
		{
			return g_iBoss[slot];
		}
	}
	return 0;
}

/**
 * The window has room for a legend: none yet (LEGENDS_WAVE_DELAY after it
 * opened), or, in a one-wave mission, the last one left
 * titan_legends_single_wave_interval seconds ago (#910). One wave legend at a
 * time; the cap of titan_legends_max_active counts every legend out (#1080).
 */
static bool Spawn_WindowHasRoom()
{
	// #1155: a story-boss map (Machine Attacks) has no wave or one-wave cadence legend.
	if (!Legends_StoryAllows(g_bStoryMap, false)
		|| !g_bWindowOpen || Spawn_WaveLegendOut() != 0 || Legends_ActiveCount() >= Legends_MaxActive())
	{
		return false;
	}
	if (!g_bSpawnedThisWindow)
	{
		return GetEngineTime() - g_fWindowOpenedAt >= LEGENDS_WAVE_DELAY;
	}
	return Legends_RespawnDue(Legends_MaxWaves(), Scale_SingleWaveInterval(), GetEngineTime() - g_fBossGoneAt);
}

public void Spawn_OnPlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bRobotServer || !Spawn_WindowHasRoom())
	{
		return;
	}
	int userid = event.GetInt("userid");
	int client = GetClientOfUserId(userid);
	if (client == 0 || !IsFakeClient(client) || GetClientTeam(client) != Legends_RobotTeam() || Legends_IsLegend(client))
	{
		return;
	}
	// The MvM spawner sets the robot up right after the spawn: promote after it.
	CreateTimer(0.2, Timer_Promote, userid, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_Promote(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !Spawn_CanPromote(client))
	{
		return Plugin_Stop;
	}
	Legend legend;
	if (Poll_Pick(legend)) // none standing: the wave goes on without one (#1975)
	{
		// The wave's own origin, even on a bot that was an egg or test legend before (#1075).
		Spawn_Promote(client, legend, LEGENDS_ORIGIN_POOL);
	}
	return Plugin_Stop;
}

static bool Spawn_CanPromote(int client)
{
	if (!g_bRobotServer || !g_bAttrib || !Spawn_WindowHasRoom() || Legends_CountHumans() == 0)
	{
		return false;
	}
	if (MvmSupport_LastRobot())
	{
		return false; // nothing waits for a legend (#1840): the wave would end with this robot's promotion
	}
	if (!IsClientInGame(client) || !IsPlayerAlive(client) || GetClientTeam(client) != Legends_RobotTeam()
		|| Legends_IsLegend(client))
	{
		return false;
	}
	// Sentry busters keep their job.
	char text[PLATFORM_MAX_PATH];
	GetClientModel(client, text, sizeof(text));
	if (StrContains(text, "buster", false) != -1)
	{
		return false;
	}
	GetClientName(client, text, sizeof(text));
	return StrContains(text, "buster", false) == -1;
}

/**
 * `client` becomes `legend` in a free slot (#1080); `origin`: what its fight
 * reports (LEGENDS_ORIGIN_*). False when the bot already is a legend or every
 * slot is taken (callers check the cap first).
 */
bool Spawn_Promote(int client, const Legend legend, int origin)
{
	if (Legends_IsLegend(client))
	{
		return false;
	}
	int slot = Legends_FreeSlot();
	if (slot == -1)
	{
		return false;
	}
	g_iBoss[slot] = client;
	g_iBossUserId[slot] = GetClientUserId(client);
	g_Boss[slot] = legend;
	g_iBossOrigin[slot] = origin;
	g_bBossNeutral[slot] = !g_bRobotServer;
	g_iBossTeam[slot] = GetClientTeam(client);
	for (int i = 0; i <= MaxClients; i++)
	{
		g_iBossDamage[slot][i] = 0;
		g_iBossDealt[slot][i] = 0;
	}
	// Tougher with every human in the fight and by mode (#862, #1052), still capped by the pool.
	int poolHealth = Scale_SpawnHealth(legend);
	int robotHealth = SpawnOpts_Health(client, legend, poolHealth, Scale_PlayHealth(poolHealth)); // more on x1000 (#1464), or sm_spawnlegend health (#1081)
	g_iBossRobotHealth[slot] = robotHealth;
	g_iBossLastHealth[slot] = robotHealth;
	g_iBossFatalRemaining[slot] = -1;
	if (Legends_OriginIsWave(origin))
	{
		g_bSpawnedThisWindow = true;
		// The random pick, for the server logs (#871): never the last one twice in a row.
		LogMessage("Legends: spawned Legend %s %s (slot %d) as robot slot %d, last pool legend here was slot %d",
			legend.numeral, legend.name, legend.slot, slot, g_iLastSlot);
	}
	g_iLastSlot = legend.slot;

	MvmBoss_Capture(client, slot); // its robot's wave icon, before the class changes (#1294)
	TFClassType cls = view_as<TFClassType>(legend.classType);
	if (TF2_GetPlayerClass(client) != cls)
	{
		TF2_SetPlayerClass(client, cls, false, true);
		TF2_RegeneratePlayer(client);
	}

	// The spawner's attributes go; the legend is a slow, heavy giant with its robot health.
	TF2Attrib_RemoveAll(client);
	TF2Attrib_SetByDefIndex(client, 26, float(robotHealth - Legends_ClassBaseHealth(legend.classType)));
	TF2Attrib_SetByDefIndex(client, 107, 0.6);
	TF2Attrib_SetByDefIndex(client, 252, 0.4);
	TF2Attrib_SetByDefIndex(client, 329, 0.4);
	if (!g_bRobotServer)
	{
		// A neutral legend (#862): no medic, dispenser or health pack heals it, on either side.
		TF2Attrib_SetByDefIndex(client, 69, 0.0);
		TF2Attrib_SetByDefIndex(client, 109, 0.0);
	}

	Spawn_StripWearables(client);
	for (int i = 0; i < legend.weaponCount; i++)
	{
		Spawn_GiveWeapon(client, legend.classType, legend.weapons[i]);
	}
	for (int i = 0; i < legend.cosmeticCount; i++)
	{
		Spawn_GiveCosmetic(client, legend.classType, legend.cosmetics[i], legend.cosmeticPaint[i], legend.cosmeticStyle[i], legend.cosmeticUnusual[i]);
	}
	Spawn_RefillAmmo(client);
	Titan_SwitchToSlot(client, GetPlayerWeaponSlot(client, 0) != -1 ? 0 : 2);

	char model[PLATFORM_MAX_PATH];
	if (Legends_RobotModel(legend.classType, model, sizeof(model)))
	{
		SetVariantString(model);
		AcceptEntityInput(client, "SetCustomModel");
		SetEntProp(client, Prop_Send, "m_bUseClassAnimations", 1);
	}
	Spawn_SetScale(client, SpawnOpts_Scale(client, Spawn_HullHits(client, 0.0, LEGENDS_MODEL_SCALE) ? LEGENDS_GIANT_SCALE : LEGENDS_MODEL_SCALE));
	GetClientAbsOrigin(client, s_fLastPos[slot]);
	s_iStillTicks[slot] = 0;
	SetEntProp(client, Prop_Send, "m_bIsMiniBoss", 1);
	SetEntityHealth(client, robotHealth);
	// The fight hooks go on before Stats_Apply's, so each hit is held to the cap (#1152) before the enrage reads it.
	SDKHook(client, SDKHook_OnTakeDamageAlive, Fight_OnTakeDamage);
	SDKHook(client, SDKHook_OnTakeDamageAlivePost, Fight_OnTakeDamagePost);
	Stats_Apply(client, legend); // giant robot strength (#1083)
	BossBar_Update(client); // the boss health bar (#1082)

	char title[128];
	Legends_Title(legend, title, sizeof(title));
	GetClientName(client, g_sBossOriginalName[slot], sizeof(g_sBossOriginalName[]));
	SetClientName(client, title);
	Spawn_NameTag(client, slot, title);

	FightLog_Start(slot, client); // its damage line when it leaves (#1155)
	HitGuard_Promoted(client, slot); // fights as the legend, health checked in a second (#1152)
	FightRules_Promoted(client, slot); // its bot at Expert, no player heals it (#1208)
	MvmBoss_Promoted(client, slot); // robot servers: no bomb, not a wave member, hunts the defenders, full damage (#1294)

	char color[8], health[16];
	Legends_TeamColor(legend, color, sizeof(color));
	Titan_FormatBigNumber(robotHealth, health, sizeof(health));
	if (g_bRobotServer)
	{
		PrintToChatAll("\x07%s%s\x01 has joined the wave with \x07%s%s\x01 health!", color, title, color, health);
	}
	else
	{
		PrintToChatAll("\x07%s%s\x01 has joined the fight with \x07%s%s\x01 health: RED and BLU can both hurt it!", color, title, color, health);
	}
	EmitSoundToAll(LEGENDS_TANK_SOUND);
	Powers_Start(client);
	Neutral_OnPromoted(client);
	Unstick_Promoted(client, slot); // robot servers: only where robots walk from (#1272)
	Scale_LogSpawn(slot);
	return true;
}

/* -------------------------------- size (#862) ------------------------------- */

/**
 * TF2's own SetModelScale input: the model, its hitboxes and the collision
 * bounds grow together (setting m_flModelScale alone leaves the bounds small).
 */
static void Spawn_SetScale(int client, float scale)
{
	char value[16];
	FormatEx(value, sizeof(value), "%.2f 0", scale);
	SetVariantString(value);
	AcceptEntityInput(client, "SetModelScale");
	SetEntPropFloat(client, Prop_Send, "m_flModelScale", scale);
}

public bool Spawn_TraceWorld(int entity, int contentsMask, any data)
{
	// The map only: players (the robots, the humans) move out of the way.
	return entity == 0 || entity > MaxClients;
}

/**
 * The player hull at `scale` hits the map from the legend's feet (a step up)
 * to `ahead` units in front of it: 0 tests where it stands.
 */
static bool Spawn_HullHits(int client, float ahead, float scale)
{
	float start[3], end[3], angles[3], dir[3];
	GetClientAbsOrigin(client, start);
	start[2] += 8.0;
	end = start;
	if (ahead > 0.0)
	{
		GetClientEyeAngles(client, angles);
		angles[0] = 0.0;
		GetAngleVectors(angles, dir, NULL_VECTOR, NULL_VECTOR);
		ScaleVector(dir, ahead);
		AddVectors(start, dir, end);
	}
	float mins[3], maxs[3];
	mins[0] = -24.0 * scale;
	mins[1] = -24.0 * scale;
	maxs[0] = 24.0 * scale;
	maxs[1] = 24.0 * scale;
	maxs[2] = 82.0 * scale;
	TR_TraceHullFilter(start, end, mins, maxs, MASK_PLAYERSOLID, Spawn_TraceWorld, client);
	return TR_DidHit();
}

/**
 * Each power tick: a legend above the giant size that has stood still for
 * LEGENDS_STUCK_SECONDS with the map in front of its hull (a door, a low
 * ceiling) where a giant would fit goes down to the giant size for good. The
 * name over its head follows any new size.
 */
void Spawn_SizeTick(int client)
{
	int slot = Legends_SlotOf(client);
	if (slot == -1)
	{
		return;
	}
	Spawn_TagSize(client, slot);
	float scale = GetEntPropFloat(client, Prop_Send, "m_flModelScale");
	if (scale <= LEGENDS_GIANT_SCALE)
	{
		return;
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	if (GetVectorDistance(pos, s_fLastPos[slot]) > LEGENDS_STUCK_UNITS)
	{
		s_fLastPos[slot] = pos;
		s_iStillTicks[slot] = 0;
		return;
	}
	if (++s_iStillTicks[slot] < LEGENDS_STUCK_SECONDS)
	{
		return;
	}
	s_iStillTicks[slot] = 0;
	// Its own size: staff bring legends up to 3.0 (#3436).
	if (Spawn_HullHits(client, 32.0, scale) && !Spawn_HullHits(client, 32.0, LEGENDS_GIANT_SCALE))
	{
		Spawn_SetScale(client, LEGENDS_GIANT_SCALE);
		Spawn_TagSize(client, slot);
	}
}

/** Places the name for the legend's size, only when that changed (#1445). */
static void Spawn_TagSize(int client, int slot)
{
	int tag = EntRefToEntIndex(g_iBossNameTag[slot]);
	float scale = Titan_OverheadPlayerScale(client);
	if (tag <= MaxClients || scale == s_fTagScale[slot])
	{
		return;
	}
	s_fTagScale[slot] = scale;
	Titan_SetWorldTextLayout(tag, Titan_OverheadTextHeight(scale, false, LEGENDS_TAG_SIZE),
		Titan_OverheadTextSize(scale, LEGENDS_TAG_SIZE));
}

/** The name is sent to nobody while its legend is hidden (#1446): some powers make it invisible. */
public Action Spawn_TagTransmit(int entity, int viewer)
{
	int flags = GetEdictFlags(entity);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(entity, flags ^ FL_EDICT_ALWAYS);
	}
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		int client = g_iBoss[slot];
		if (client > 0 && EntRefToEntIndex(g_iBossNameTag[slot]) == entity)
		{
			return IsClientInGame(client) && !Titan_IsHidden(client) ? Plugin_Continue : Plugin_Handled;
		}
	}
	return Plugin_Continue;
}

/** "Legend IV · Name" floating over the robot's head, in its team colour, sized with it. */
static void Spawn_NameTag(int client, int slot, const char[] title)
{
	int color[4] = {255, 64, 64, 255};
	if (g_Boss[slot].blu)
	{
		color[0] = 153;
		color[1] = 204;
		color[2] = 255;
	}
	float scale = Titan_OverheadPlayerScale(client);
	int text = Titan_CreateWorldText(client, title, Titan_OverheadTextHeight(scale, false, LEGENDS_TAG_SIZE),
		Titan_OverheadTextSize(scale, LEGENDS_TAG_SIZE), color);
	if (text <= 0)
	{
		return;
	}
	g_iBossNameTag[slot] = EntIndexToEntRef(text);
	s_fTagScale[slot] = scale;
	SDKHook(text, SDKHook_SetTransmit, Spawn_TagTransmit);
}

/**
 * Undo the legend of `slot` on its bot (the name, the tag, the attributes, the
 * hooks) and free the slot. The bot itself stays to the game (dead, or killed
 * by the caller). leaving: the bot is disconnecting (also every client at a
 * map change), so only the state is forgotten; renaming it then crashes the
 * server in SetName (#998).
 */
void Spawn_Clear(int slot, bool leaving = false)
{
	int client = g_iBoss[slot];
	if (client == 0)
	{
		return;
	}
	FightLog_End(slot, client, leaving); // one game log line of the damage players scored (#1155)
	MvmSupport_Cleared(slot, leaving); // its entry on the wave bar goes (#1840)
	if (Legends_OriginIsWave(g_iBossOrigin[slot]))
	{
		g_fBossGoneAt = GetEngineTime(); // a one-wave mission's next legend counts from here (#910)
	}
	Powers_Stop(slot);
	Stats_Clear(client);
	BossBar_Hide(client); // the boss health bar moves to the next legend or goes (#1082)
	bool neutral = g_bBossNeutral[slot];
	int userid = g_iBossUserId[slot];
	g_iBoss[slot] = 0;
	g_iBossUserId[slot] = 0;
	g_iBossOrigin[slot] = LEGENDS_ORIGIN_POOL;
	g_bBossNeutral[slot] = false;
	g_iBossFatalRemaining[slot] = -1;
	int tag = EntRefToEntIndex(g_iBossNameTag[slot]);
	if (tag > MaxClients)
	{
		RemoveEntity(tag);
	}
	g_iBossNameTag[slot] = INVALID_ENT_REFERENCE;
	// A neutral legend's bot leaves with it (#862): kicked, friendly fire back as it was when none is left.
	if (neutral)
	{
		Neutral_OnCleared(userid);
	}
	if (leaving || !IsClientInGame(client))
	{
		g_sBossOriginalName[slot][0] = '\0';
		return;
	}
	SDKUnhook(client, SDKHook_OnTakeDamageAlive, Fight_OnTakeDamage);
	SDKUnhook(client, SDKHook_OnTakeDamageAlivePost, Fight_OnTakeDamagePost);
	if (g_bAttrib)
	{
		TF2Attrib_RemoveAll(client);
	}
	SetEntProp(client, Prop_Send, "m_bIsMiniBoss", 0);
	Spawn_SetScale(client, 1.0);
	if (g_sBossOriginalName[slot][0] != '\0')
	{
		SetClientName(client, g_sBossOriginalName[slot]);
	}
	g_sBossOriginalName[slot][0] = '\0';
}

/** Every legend out leaves (map end, plugin end, a window that closes); `leaving` as Spawn_Clear. */
void Spawn_ClearAll(bool leaving = false)
{
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		Spawn_Clear(slot, leaving);
	}
}
