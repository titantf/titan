// titan-consumables: Call of Sentry (titantf/titan#268), Rise from the Dead
// (#284) and the Grave Surprise (#1252). Using one only arms it for that player: no API call, the unit is
// held back from the slot count (like the MvM Tour Ticket). At the user's next
// real death in a running round it is consumed through `store.consume`, and
// after the server confirms:
//   Call of Sentry      a level 2 sentry of the user's team, built by the user,
//                       stands where they fell for a minute (nextdeath_sentry.sp)
//   Rise from the Dead  the user respawns where they fell, once
//   Grave Surprise      zombies rise where they fell and fight for their team
//                       (zombies.sp); a pit or a spawn room is no reason to wait,
//                       they rise at the nearest safe spot
//
// An armed item stays armed over round ends and does not count a Dead Ringer
// feign, a death outside a running round, a fall into a map's kill trigger, a
// death with no room for it or one while a bot plays for the AFK player (#1417).
// Leaving the server or a map change drops it: it was never spent, so it simply
// stays in the inventory. One of each per player.
//
// All can be armed at once: each has its own consume, and a place taken by the
// other (or by anyone else) makes the later one stand beside it.
// Not in Arena, MvM, boss modes, Prop Hunt, Deathrun, SF2 or Dodgeball; the
// Grave Surprise also works in Arena and MvM. Rise from the Dead is also not for Super Zombie Fortress (#3734).

#include <titan/autoplay>

#define NEXT_KINDS 3
#define NEXT_SENTRY 0
#define NEXT_RISE 1
#define NEXT_GRAVE 2

#define NEXT_RISE_WINDOW 8.0 // a user who respawned on their own is moved back this long after the death
#define NEXT_RADIUS 64.0
#define NEXT_TRIES 8
#define NEXT_DROP 2000.0 // a death in the air counts at the ground below it

static const char s_sNextName[NEXT_KINDS][] = { "Call of Sentry", "Rise from the Dead", "Grave Surprise" };
static const char s_sNextFunction[NEXT_KINDS][] = { SENTRYCALL_FUNCTION, RISE_FUNCTION, GRAVE_FUNCTION };

static ConsumePending s_NextArmed[(MAXPLAYERS + 1) * NEXT_KINDS]; // userid 0 = nothing armed

void NextDeath_Precache()
{
	NextDeath_PrecacheSentry();
	PrecacheSound(SOUND_APPEAR);
	Titan_PrecacheParticle(PRTCL_APPEAR);
}

/** NEXT_SENTRY, NEXT_RISE, NEXT_GRAVE, or -1 for every other function. */
int NextDeath_Kind(const char[] fn)
{
	for (int kind = 0; kind < NEXT_KINDS; kind++)
	{
		if (StrEqual(fn, s_sNextFunction[kind]))
		{
			return kind;
		}
	}
	return -1;
}

/** The shared-cheat rules, and never in Arena, where a death is for the round. The zombies also go with normal servers and MvM. */
bool NextDeath_ModeAllows(int kind)
{
	if (kind == NEXT_GRAVE)
	{
		return Gamemode_IsNormalMode() && !Gamemode_IsDodgeball();
	}
	return Gamemode_SharedCheatRules() && !Gamemode_IsArena();
}

/** A death now counts: a running round, in Arena too, but no sudden death and not while waiting for players (#3914). */
bool NextDeath_RoundCounts()
{
	return Gamemode_IsRoundActive() && (GameRules_GetRoundState() == RoundState_RoundRunning || Gamemode_IsArena());
}

static int NextDeath_Index(int client, int kind)
{
	return client * NEXT_KINDS + kind;
}

static bool NextDeath_IsArmed(int client, int kind)
{
	int userid = s_NextArmed[NextDeath_Index(client, kind)].userid;
	return userid != 0 && userid == GetClientUserId(client);
}

/** Refusals before arming (alive and on a team: Field_CheckUsable): nothing is held back. */
bool NextDeath_CheckUsable(int client, int kind)
{
	if (NextDeath_IsArmed(client, kind))
	{
		Titan_PrintPlain(client, "\x07FF4040You already have a %s armed for your next death. The item was not consumed.", s_sNextName[kind]);
		return false;
	}
	if (kind == NEXT_SENTRY && NextDeath_SentryStands(client))
	{
		Titan_PrintPlain(client, "\x07FF4040The sentry gun you called still stands. The item was not consumed.");
		return false;
	}
	return kind != NEXT_GRAVE || Zombies_GraveUsable(client);
}

/** The gate passed (Slots_OpenChoice): arm the item in `slot` until the next death. */
void NextDeath_Arm(int client, int slot, int kind)
{
	if (!g_bApi)
	{
		Cons_Refuse(client, s_sNextFunction[kind], true, "api_missing", "Items cannot be used on this server right now (its service plugin is not running). The item was not consumed.");
		return;
	}
	int index = slot - 1;
	ConsumePending armed;
	armed.userid = GetClientUserId(client);
	armed.slot = Slots_WireSlot(slot);
	armed.target = 0;
	armed.session[0] = '\0';
	armed.choice[0] = '\0';
	strcopy(armed.itemRef, sizeof(armed.itemRef), g_sSlotRef[client][index]);
	strcopy(armed.func, sizeof(armed.func), s_sNextFunction[kind]);
	strcopy(armed.name, sizeof(armed.name), g_sSlotName[client][index]);
	strcopy(armed.quality, sizeof(armed.quality), g_sSlotQuality[client][index]);
	armed.state = CONSUME_WAIT;
	armed.queuedAt = 0.0;
	s_NextArmed[NextDeath_Index(client, kind)] = armed;
	Slots_AddSpent(client, armed.itemRef, 1); // held back: the slot shows one less until the death or the drop
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	if (kind == NEXT_SENTRY)
	{
		Titan_PrintPlainAll("%s armed a \x07008EC1Call of Sentry\x01: a sentry gun will stand where they fall next!", name);
	}
	else if (kind == NEXT_GRAVE)
	{
		// only to the user: the other team must not know
		Titan_PrintToChat(client, "Your \x07AC00E6Grave Surprise\x01 is armed: zombies will rise where you fall next.");
	}
	else
	{
		Titan_PrintPlainAll("%s armed \x07008EC1Rise from the Dead\x01: their next death will not be the end!", name);
	}
	Titan_PrintToChat(client, "It is used only when you next die in a running round. If you leave or the map changes first, it stays in your inventory.");
	Cons_Log(client, s_sNextFunction[kind], "armed");
	LogMessage("%s: %L armed it for the next death", s_sNextName[kind], client);
}

/** Drop an armed item (never spent). */
static void NextDeath_Drop(int client, int kind, const char[] reason)
{
	int i = NextDeath_Index(client, kind);
	if (s_NextArmed[i].userid == 0)
	{
		return;
	}
	if (Cons_IsHuman(client) && NextDeath_IsArmed(client, kind))
	{
		Slots_AddSpent(client, s_NextArmed[i].itemRef, -1);
	}
	s_NextArmed[i].userid = 0;
	char what[64];
	Format(what, sizeof(what), "dropped reason=%s", reason);
	Cons_Log(client, s_sNextFunction[kind], what);
}

/** The player left: armed items are kept, their sentry goes. */
void NextDeath_ResetClient(int client)
{
	for (int kind = 0; kind < NEXT_KINDS; kind++)
	{
		NextDeath_Drop(client, kind, "left");
	}
	NextDeath_RemoveSentry(client);
}

/** Every armed item is kept; the sentries go with the map. */
void NextDeath_OnMapEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		for (int kind = 0; kind < NEXT_KINDS; kind++)
		{
			NextDeath_Drop(client, kind, "map_change");
		}
		NextDeath_ForgetSentry(client);
	}
}

/* -------------------------------- the death ------------------------------- */

static void NextDeath_Keep(int client, int kind, const char[] why)
{
	Titan_PrintPlain(client, "Your \x07008EC1%s\x01 was not used (%s). It stays armed for your next death.", s_sNextName[kind], why);
}

/** A real death (no Dead Ringer feign) of a human player. */
void NextDeath_OnDeath(int client, int inflictor)
{
	bool armed[NEXT_KINDS];
	int count = 0;
	for (int kind = 0; kind < NEXT_KINDS; kind++)
	{
		armed[kind] = NextDeath_IsArmed(client, kind);
		count += armed[kind] ? 1 : 0;
	}
	int team = GetClientTeam(client);
	if (count == 0 || team < 2 || !NextDeath_RoundCounts() || TitanAutoplay_Is(client))
	{
		return; // waiting for players, humiliation, sudden death or AFK autoplay: it waits for a death that counts
	}
	char classname[32];
	bool pit = inflictor > MaxClients && IsValidEntity(inflictor)
		&& GetEntityClassname(inflictor, classname, sizeof(classname)) && StrEqual(classname, "trigger_hurt");
	float pos[3], angles[3], spot[3], mins[3], maxs[3];
	char why[96];
	GetClientAbsOrigin(client, pos);
	GetClientEyeAngles(client, angles);
	for (int kind = 0; kind < NEXT_KINDS; kind++)
	{
		if (!armed[kind])
		{
			continue;
		}
		NextDeath_Hull(kind, mins, maxs);
		if (kind == NEXT_GRAVE)
		{
			if (Zombies_GraveAllowed(pos, spot, why, sizeof(why)))
			{
				NextDeath_Consume(client, kind, pos, angles[1], team);
			}
			else
			{
				NextDeath_Keep(client, kind, why);
			}
		}
		else if (pit)
		{
			NextDeath_Keep(client, kind, "the map killed you there");
		}
		else if (kind == NEXT_SENTRY && !Cons_HasRoom())
		{
			Cons_FreeRoom();
			Cons_Log(client, s_sNextFunction[kind], "kept reason=entity_limit");
			NextDeath_Keep(client, kind, "the server is too full of entities right now");
		}
		else if (!NextDeath_FindSpot(pos, mins, maxs, client, kind, spot))
		{
			NextDeath_Keep(client, kind, "there was no room for it there");
		}
		else
		{
			NextDeath_Consume(client, kind, pos, angles[1], team);
		}
	}
}

/** Consume the armed item. Where and when the user fell travels in `choice` to NextDeath_Apply. */
static void NextDeath_Consume(int client, int kind, const float pos[3], float yaw, int team)
{
	int i = NextDeath_Index(client, kind);
	ConsumePending pending;
	pending = s_NextArmed[i];
	JSONObject payload = new JSONObject();
	payload.SetString("itemRef", pending.itemRef);
	payload.SetInt("slot", pending.slot);
	char eventId[80];
	bool queued = g_bApi && TitanAPI_EmitEx(client, TITAN_EV_STORE_CONSUME, payload, TITAN_EV_STORE_CONSUME_FLAGS, eventId, sizeof(eventId));
	delete payload;
	if (!queued)
	{
		Cons_Log(client, s_sNextFunction[kind], "refuse kind=fault reason=queue_failed");
		NextDeath_Keep(client, kind, "titan.tf cannot be reached right now");
		return;
	}
	s_NextArmed[i].userid = 0;
	// The held-back unit is now the queued spend: results.sp settles it, or
	// gives it back on a refusal.
	TitanAPI_GetSessionId(client, pending.session, sizeof(pending.session));
	FormatEx(pending.choice, sizeof(pending.choice), "%.1f %.1f %.1f %.1f %d %.2f", pos[0], pos[1], pos[2], yaw, team, GetGameTime());
	pending.state = CONSUME_WAIT;
	pending.queuedAt = GetEngineTime();
	g_Pending.SetArray(eventId, pending, sizeof(pending));
	Results_KeepWaiting(client, eventId, pending.func);
	Cons_Log(client, s_sNextFunction[kind], "use path=wait");
}

/** The server confirmed the consume. False = refund (also after a plugin reload, which loses the place). */
bool NextDeath_Apply(int client, int kind, const char[] choice)
{
	char parts[6][24];
	if (kind == -1 || ExplodeString(choice, " ", parts, sizeof(parts), sizeof(parts[])) != sizeof(parts))
	{
		return false;
	}
	float pos[3];
	for (int i = 0; i < 3; i++)
	{
		pos[i] = StringToFloat(parts[i]);
	}
	float yaw = StringToFloat(parts[3]);
	int team = StringToInt(parts[4]);
	if (GetClientTeam(client) != team)
	{
		return false; // the user changed sides since
	}
	if (kind == NEXT_GRAVE)
	{
		return Zombies_RaiseGrave(client, pos, team);
	}
	return kind == NEXT_SENTRY ? NextDeath_BuildSentry(client, pos, yaw, team) : NextDeath_Rise(client, pos, yaw, StringToFloat(parts[5]));
}

/* --------------------------------- places --------------------------------- */

void NextDeath_Hull(int kind, float mins[3], float maxs[3])
{
	mins[0] = -24.0;
	mins[1] = -24.0;
	mins[2] = 0.0;
	maxs[0] = 24.0;
	maxs[1] = 24.0;
	maxs[2] = kind == NEXT_SENTRY ? 66.0 : 82.0;
}

/** What takes up room: the map, props, buildings and living players, but no debris, dropped packs, weapons or projectiles. */
public bool NextDeath_TraceSolid(int entity, int contentsMask, any client)
{
	if (entity > 0 && entity <= MaxClients)
	{
		return entity != client && IsPlayerAlive(entity);
	}
	if (entity <= 0)
	{
		return true;
	}
	switch (GetEntProp(entity, Prop_Data, "m_CollisionGroup"))
	{
		// debris (1-3), weapons (11), projectiles (13, 20, 24, 27) and shields (23)
		case 1, 2, 3, 11, 13, 20, 23, 24, 27:
		{
			return false;
		}
	}
	return true;
}

/**
 * A free place for the hull on the ground where the user fell, or NEXT_RADIUS
 * units beside it, outside kill triggers. A sentry also needs fixed ground and
 * stays out of the spawn rooms. `client` is the one player who does not block it.
 */
bool NextDeath_FindSpot(const float fell[3], const float mins[3], const float maxs[3], int client, int kind, float out[3])
{
	float from[3], to[3], base[3], normal[3];
	from = fell;
	from[2] += 16.0;
	to = fell;
	to[2] -= NEXT_DROP;
	TR_TraceRayFilter(from, to, MASK_PLAYERSOLID, RayType_EndPoint, Cons_TraceIgnorePlayers);
	if (!TR_DidHit() || TR_StartSolid())
	{
		return false;
	}
	TR_GetEndPosition(base);
	TitanSpots_ReadMap();
	float first = GetRandomFloat(0.0, 360.0);
	for (int i = 0; i <= NEXT_TRIES; i++)
	{
		from = base;
		if (i > 0)
		{
			float yaw = DegToRad(first + 360.0 / NEXT_TRIES * i);
			from[0] += Cosine(yaw) * NEXT_RADIUS;
			from[1] += Sine(yaw) * NEXT_RADIUS;
			float eye[3], side[3];
			eye = base;
			eye[2] += 40.0;
			side = from;
			side[2] += 40.0;
			TR_TraceRayFilter(eye, side, MASK_PLAYERSOLID, RayType_EndPoint, Cons_TraceIgnorePlayers);
			if (TR_DidHit())
			{
				continue; // a wall between the two places
			}
		}
		from[2] += 16.0;
		to = from;
		to[2] -= 96.0;
		TR_TraceHullFilter(from, to, mins, maxs, MASK_PLAYERSOLID, NextDeath_TraceSolid, client);
		if (!TR_DidHit() || TR_StartSolid())
		{
			continue; // a drop, or taken
		}
		int ground = TR_GetEntityIndex();
		TR_GetPlaneNormal(INVALID_HANDLE, normal);
		if (normal[2] < 0.7 || (ground > 0 && (kind == NEXT_SENTRY || ground <= MaxClients)))
		{
			continue; // too steep, on somebody's head, or a sentry on something that moves
		}
		TR_GetEndPosition(out);
		if (TitanSpots_InTrigger(out, TITAN_SPOTS_HURTS, 0.0) || (kind == NEXT_SENTRY && TitanSpots_InTrigger(out, TITAN_SPOTS_ROOMS, 32.0)))
		{
			continue;
		}
		return true;
	}
	return false;
}

/* ---------------------------------- Rise ---------------------------------- */

static bool NextDeath_Rise(int client, const float fell[3], float yaw, float fellAt)
{
	if (!IsPlayerAlive(client))
	{
		TF2_RespawnPlayer(client);
	}
	else if (GetGameTime() - fellAt > NEXT_RISE_WINDOW)
	{
		return false; // back in the game for a while: pulling them back would only hurt
	}
	if (!IsPlayerAlive(client))
	{
		return false;
	}
	float mins[3], maxs[3], spot[3];
	GetClientMins(client, mins);
	GetClientMaxs(client, maxs);
	bool there = NextDeath_FindSpot(fell, mins, maxs, client, NEXT_RISE, spot);
	if (there)
	{
		float angles[3], still[3];
		angles[1] = yaw;
		spot[2] += 1.0;
		TeleportEntity(client, spot, angles, still);
		spot[2] += 40.0;
		if (Cons_HasRoom())
		{
			Cons_Particle(spot, PRTCL_APPEAR, 3.0);
		}
		EmitAmbientSound(SOUND_APPEAR, spot, client);
	}
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	if (there)
	{
		Titan_PrintPlainAll("%s \x07008EC1rose from the dead\x01 right where they fell!", name);
	}
	else
	{
		Titan_PrintPlainAll("%s \x07008EC1rose from the dead\x01 at their spawn!", name);
		Titan_PrintPlain(client, "There was no room left where you fell, so you came back at your spawn.");
	}
	LogMessage("Rise from the Dead: %L is back %s", client, there ? "where they fell" : "at the spawn (no room where they fell)");
	return true;
}
