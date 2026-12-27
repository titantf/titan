// Helpers of revives-test.sp (titantf/titan#901): places, deaths, markers and what a player sees and hears of a revive.

/** Free, flat places near `centre`, SPOT_GAP apart. How many. */
int Spots_Find(const float centre[3], float keepOff)
{
	int count = 0;
	float from[3], to[3], normal[3], place[3], floor[3];
	for (int ring = 1; ring <= 8 && count < SPOTS; ring++)
	{
		for (int x = -ring; x <= ring && count < SPOTS; x++)
		{
			for (int y = -ring; y <= ring && count < SPOTS; y++)
			{
				if ((x != ring && x != -ring && y != ring && y != -ring) || SquareRoot(float(x * x + y * y)) * SPOT_GAP < keepOff)
				{
					continue;
				}
				from[0] = to[0] = centre[0] + x * SPOT_GAP;
				from[1] = to[1] = centre[1] + y * SPOT_GAP;
				from[2] = centre[2] + 150.0;
				to[2] = centre[2] - 400.0;
				if (TR_PointOutsideWorld(from))
				{
					continue;
				}
				TR_TraceHullFilter(from, to, { -60.0, -60.0, 0.0 }, { 60.0, 60.0, 83.0 }, MASK_PLAYERSOLID, NoPlayer);
				TR_GetPlaneNormal(null, normal);
				if (TR_StartSolid() || !TR_DidHit() || normal[2] < 0.99)
				{
					continue;
				}
				TR_GetEndPosition(place);
				// A floor that only holds players: a marker falls through it.
				TR_TraceHullFilter(from, to, { -10.0, -10.0, 0.0 }, { 10.0, 10.0, 10.0 }, MASK_SOLID, NoPlayer);
				TR_GetEndPosition(floor);
				if (FloatAbs(floor[2] - place[2]) > 8.0)
				{
					continue;
				}
				if (Spots_Hurts(place) || TR_GetPointContents(place) & MASK_WATER)
				{
					continue;
				}
				place[2] += 1.0;
				g_fSpot[count++] = place;
			}
		}
	}
	return count;
}

/** The middle of a brush or point entity of this class, 0 0 0 when the map has none. */
void Middle(const char[] classname, float centre[3])
{
	int entity = FindEntityByClassname(-1, classname);
	centre = { 0.0, 0.0, 0.0 };
	if (entity == -1)
	{
		return;
	}
	float mins[3], maxs[3];
	GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", centre);
	GetEntPropVector(entity, Prop_Data, "m_vecMins", mins);
	GetEntPropVector(entity, Prop_Data, "m_vecMaxs", maxs);
	for (int i = 0; i < 3; i++)
	{
		centre[i] += (mins[i] + maxs[i]) / 2.0;
	}
}

bool Spots_Hurts(const float place[3])
{
	int trigger = -1;
	float origin[3], mins[3], maxs[3];
	while ((trigger = FindEntityByClassname(trigger, "trigger_hurt")) != -1)
	{
		GetEntPropVector(trigger, Prop_Data, "m_vecAbsOrigin", origin);
		GetEntPropVector(trigger, Prop_Data, "m_vecMins", mins);
		GetEntPropVector(trigger, Prop_Data, "m_vecMaxs", maxs);
		bool inside = true;
		for (int i = 0; i < 3; i++)
		{
			inside = inside && place[i] > origin[i] + mins[i] - 80.0 && place[i] < origin[i] + maxs[i] + 80.0;
		}
		if (inside)
		{
			return true;
		}
	}
	return false;
}

/** Neither players nor what a player walks through: debris such as ammo packs, weapons, projectiles, shields. */
public bool NoPlayer(int entity, int contentsMask)
{
	if (entity < 1)
	{
		return true;
	}
	if (entity <= MaxClients)
	{
		return false;
	}
	switch (GetEntProp(entity, Prop_Data, "m_CollisionGroup"))
	{
		case 1, 2, 3, 11, 13, 20, 23, 24, 27:
		{
			return false;
		}
	}
	return true;
}

bool In(int bot)
{
	return bot > 0 && IsClientInGame(bot);
}

bool Up(int bot)
{
	return In(bot) && IsPlayerAlive(bot);
}

/** On `team` as `class`, alive and at the own place. */
void Ready(int index, int team, TFClassType class)
{
	int bot = g_iBot[index];
	if (!In(bot))
	{
		return;
	}
	if (GetClientTeam(bot) != team)
	{
		ChangeClientTeam(bot, team);
	}
	TF2_SetPlayerClass(bot, class);
	SetEntProp(bot, Prop_Send, "m_iDesiredPlayerClass", class);
	TF2_RespawnPlayer(bot);
	Home(index);
}

void Home(int index)
{
	if (Up(g_iBot[index]))
	{
		TeleportEntity(g_iBot[index], g_fSpot[index], NULL_VECTOR, { 0.0, 0.0, 0.0 });
	}
}

/** Everybody back as their own class; who left comes back later (Refill). */
void ReadyAll()
{
	for (int i = 0; i < BOTS; i++)
	{
		Ready(i, i < REDS ? 2 : 3, view_as<TFClassType>(i % 9 + 1));
	}
}

/** New bots for those who left. */
void Refill()
{
	char name[32];
	for (int i = 0; i < g_iWanted; i++)
	{
		if (!In(g_iBot[i]))
		{
			FormatEx(name, sizeof(name), "Merc %d", i + 1);
			g_iBot[i] = CreateFakeClient(name);
			Forget(g_iBot[i]);
		}
	}
}

void Forget(int client)
{
	g_iSpawns[client] = 0;
	g_iDone[client] = 0;
	g_bPrompt[client] = false;
	g_sBox[client][0] = '\0';
}

void ForgetAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Forget(client);
	}
}

/** An enemy, so the death leaves a marker. */
int Enemy()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Up(client) && GetClientTeam(client) == 3)
		{
			return client;
		}
	}
	return 0;
}

void Hurt(int bot, float damage)
{
	int enemy = Enemy();
	SetEntProp(bot, Prop_Data, "m_takedamage", 2);
	SDKHooks_TakeDamage(bot, enemy, enemy, damage, DMG_BULLET);
}

void Kill(int index)
{
	int bot = g_iBot[index];
	if (!Up(bot))
	{
		Check(false, "Merc %d is not alive before the death", index + 1);
		return;
	}
	GetClientAbsOrigin(bot, g_fDeath[index]);
	g_iClass[index] = view_as<int>(TF2_GetPlayerClass(bot));
	Forget(bot);
	Hurt(bot, 2000.0);
	if (IsPlayerAlive(bot))
	{
		Check(false, "%N did not die", bot);
	}
}

/** `helper` stands where `fallen` died. */
void Go(int helper, int fallen)
{
	if (Up(g_iBot[helper]))
	{
		TeleportEntity(g_iBot[helper], g_fDeath[fallen], NULL_VECTOR, { 0.0, 0.0, 0.0 });
	}
}

/** As Go, one step aside: the fallen comes back at the marker, not where the helper is. */
void GoBeside(int helper, int fallen)
{
	float at[3];
	at = g_fDeath[fallen];
	at[0] += 36.0;
	if (Up(g_iBot[helper]))
	{
		TeleportEntity(g_iBot[helper], at, NULL_VECTOR, { 0.0, 0.0, 0.0 });
	}
}

int Marker(int client, int &count = 0)
{
	int marker = -1, found = -1;
	count = 0;
	while ((marker = FindEntityByClassname(marker, "entity_revive_marker")) != -1)
	{
		if (client == 0 || GetEntPropEnt(marker, Prop_Send, "m_hOwner") == client)
		{
			found = marker;
			count++;
		}
	}
	return found;
}

int Beams()
{
	int count = 0, beam = -1;
	char effect[64];
	while ((beam = FindEntityByClassname(beam, "info_particle_system")) != -1)
	{
		GetEntPropString(beam, Prop_Data, "m_iszEffectName", effect, sizeof(effect));
		count += StrContains(effect, "medicgun_beam") == 0 ? 1 : 0;
	}
	return count;
}

bool Stuck(int bot)
{
	float at[3], mins[3], maxs[3];
	GetClientAbsOrigin(bot, at);
	GetClientMins(bot, mins);
	GetClientMaxs(bot, maxs);
	at[2] += 0.5;
	TR_TraceHullFilter(at, at, mins, maxs, MASK_PLAYERSOLID, NoPlayer);
	bool hit = TR_DidHit();
	if (hit)
	{
		char classname[64] = "the map";
		int entity = TR_GetEntityIndex();
		if (entity > 0)
		{
			GetEntityClassname(entity, classname, sizeof(classname));
		}
		LogMessage("REVTEST %N is in %s, collision group %d", bot, classname, entity > 0 ? GetEntProp(entity, Prop_Data, "m_CollisionGroup") : 0);
	}
	return hit || TR_PointOutsideWorld(at);
}

bool LineOn(int client)
{
	return g_fLine[client] > 0.0 && GetGameTime() - g_fLine[client] < 1.0;
}

bool Reviving(int client)
{
	return StrContains(g_sBox[client], "Reviving") == 0;
}

/** Dead with one marker at the place of the death. */
void Check_Marker(int index)
{
	int count, bot = g_iBot[index];
	int marker = Marker(bot, count);
	float at[3];
	if (marker != -1)
	{
		GetEntPropVector(marker, Prop_Send, "m_vecOrigin", at);
	}
	Check(!Up(bot) && count == 1 && GetVectorDistance(at, g_fDeath[index]) < 60.0, "%s as the fallen leaves one marker (%d) where they died (%.0f away, %.0f up)", g_sClass[g_iClass[index]], count, GetVectorDistance(at, g_fDeath[index]), at[2] - g_fDeath[index][2]);
}

/** The revive runs: both can see it. */
void Check_Running(int index, int helper)
{
	int bot = g_iBot[index], by = g_iBot[helper];
	Check(!Up(bot) && g_bPrompt[bot] && LineOn(bot), "%N is still down, has TF2's prompt (%d) and the line (%d)", bot, g_bPrompt[bot], LineOn(bot));
	Check(Reviving(by), "%N has the box: \"%s\"", by, g_sBox[by]);
}

/** The revive ended well for the fallen. */
void Check_Up(int index, TFClassType class = TFClass_Unknown)
{
	int bot = g_iBot[index], count;
	if (!Up(bot))
	{
		Marker(bot, count);
		Check(false, "Merc %d is back up (markers %d)", index + 1, count);
		return;
	}
	float at[3];
	GetClientAbsOrigin(bot, at);
	Marker(bot, count);
	int now = view_as<int>(TF2_GetPlayerClass(bot)), want = class == TFClass_Unknown ? g_iClass[index] : view_as<int>(class);
	Check(g_iSpawns[bot] == 1, "%N is back up once (%d)", bot, g_iSpawns[bot]);
	Check(GetVectorDistance(at, g_fDeath[index]) < 100.0, "%N is back where they fell (%.0f away)", bot, GetVectorDistance(at, g_fDeath[index]));
	Check(!Stuck(bot), "%N is not stuck", bot);
	Check(now == want, "%N is a %s, should be %s", bot, g_sClass[now], g_sClass[want]);
	Check(count == 0 && !LineOn(bot), "%N has no marker (%d) and no line (%d)", bot, count, LineOn(bot));
}

/** Does a standing player fit at `place`? The log names what is in the way. */
bool Fits(const float place[3], const char[] what)
{
	TR_TraceHullFilter(place, place, { -24.0, -24.0, 0.0 }, { 24.0, 24.0, 82.0 }, MASK_PLAYERSOLID, NoPlayer);
	bool hit = TR_DidHit();
	int entity = hit ? TR_GetEntityIndex() : -1;
	LogMessage("REVTEST room at %s: %s (entity %d)", what, hit ? "no" : "yes", entity);
	return !hit;
}

/**
 * A marker lies lower than a player stands on uneven ground, so a player does not fit there and TF2 (like the plugin) takes
 * the helper's place. Here it is held where they died: there is room for sure.
 */
void Marker_Room(int index)
{
	int marker = Marker(g_iBot[index]);
	if (marker == -1)
	{
		Check(false, "Merc %d has a marker to hold", index + 1);
		return;
	}
	float at[3];
	GetEntPropVector(marker, Prop_Send, "m_vecOrigin", at);
	Fits(at, "the marker as it fell");
	SetEntityMoveType(marker, MOVETYPE_NONE);
	TeleportEntity(marker, g_fDeath[index], NULL_VECTOR, NULL_VECTOR);
	Check(Fits(g_fDeath[index], "the held marker"), "there is room at the marker of Merc %d", index + 1);
}

/** TF2's heal of the marker for the last bit, credited to this Medic: what their medigun does. */
void Beam_Finish(int medic, int fallen)
{
	int marker = Marker(g_iBot[fallen]);
	GameData conf = new GameData("titan.revivemarker");
	StartPrepSDKCall(SDKCall_Entity);
	bool found = conf != null && PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "CTFReviveMarker::AddMarkerHealth");
	PrepSDKCall_AddParameter(SDKType_Float, SDKPass_Plain);
	Handle heal = found ? EndPrepSDKCall() : null;
	delete conf;
	Check(marker != -1 && heal != null, "the beam of Merc %d can heal the marker", medic + 1);
	if (marker != -1 && heal != null)
	{
		SetEntDataEnt2(marker, FindSendPropInfo("CTFReviveMarker", "m_hOwner") + 4, g_iBot[medic], false);
		SDKCall(heal, marker, float(GetEntProp(marker, Prop_Data, "m_iMaxHealth")));
	}
	delete heal;
}

/** There was room at the marker (only what they dropped lies there), so they stand there and not with the helper. */
void Check_AtMarker(int index)
{
	float at[3];
	if (Up(g_iBot[index]))
	{
		GetClientAbsOrigin(g_iBot[index], at);
	}
	Check(GetVectorDistance(at, g_fDeath[index]) < 20.0, "Merc %d came back at the marker, not at the helper (%.0f away)", index + 1, GetVectorDistance(at, g_fDeath[index]));
}

/** They were paid for `count` revives, and their box says that it is over. */
void Check_Paid(int helper, int count)
{
	int by = g_iBot[helper];
	Check(g_iDone[by] == count, "%N has %d finished revives, should be %d", by, g_iDone[by], count);
	Check(!Reviving(by), "the last box of %N: \"%s\"", by, g_sBox[by]);
}

void Check_StillDown(int index, const char[] why)
{
	int bot = g_iBot[index], count;
	Marker(bot, count);
	Check(!Up(bot) && count == 1, "%s: the fallen is still down with their marker (%d)", why, count);
	Check(!g_bPrompt[bot] && !LineOn(bot), "%s: TF2's prompt (%d) and the line (%d) are gone", why, g_bPrompt[bot], LineOn(bot));
}

/** Nothing of any revive is left. */
void Check_Clean(const char[] when)
{
	int count;
	Marker(0, count);
	Check(count == 0, "%s: no marker is left (%d)", when, count);
	Check(Beams() == 0, "%s: no heal beam is left (%d)", when, Beams());
	int lines = 0, boxes = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			lines += LineOn(client) ? 1 : 0;
			boxes += Reviving(client) ? 1 : 0;
		}
	}
	Check(lines == 0 && boxes == 0, "%s: no line (%d) and no box (%d) is left", when, lines, boxes);
}

void EndRound(int team)
{
	int win = CreateEntityByName("game_round_win");
	char number[4];
	IntToString(team, number, sizeof(number));
	DispatchKeyValue(win, "TeamNum", number);
	DispatchKeyValue(win, "force_map_reset", "1");
	DispatchSpawn(win);
	AcceptEntityInput(win, "RoundWin");
}

/** Seconds of a respawn wave for both teams. */
void Waves(int seconds)
{
	int rules = FindEntityByClassname(-1, "tf_gamerules");
	if (rules != -1)
	{
		SetVariantFloat(float(seconds));
		AcceptEntityInput(rules, "SetRedTeamRespawnWaveTime");
		SetVariantFloat(float(seconds));
		AcceptEntityInput(rules, "SetBlueTeamRespawnWaveTime");
	}
}
