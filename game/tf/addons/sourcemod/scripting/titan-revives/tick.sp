// The revive itself, every REVIVE_TICK: who stands on each marker, the heal
// (TF2's AddMarkerHealth, else the plugin's own), and the reward when the
// player is back up.

static bool s_bTickHeals; // the heal that runs now is Tick_Native's, not a Medic's beam

public Action Timer_ReviveTick(Handle timer)
{
	s_bTickHeals = false;
	Hud_Begin();
	Hold_TickBegin();
	if (g_bActive)
	{
		if (Revives_RoundOpen())
		{
			Tick_Markers();
		}
		else
		{
			Revives_CloseRound();
		}
	}
	Hold_TickEnd();
	Hud_End();
	return Plugin_Continue;
}

static void Tick_Markers()
{
	Native_Ensure();
	float now = GetGameTime();
	for (int record = g_Markers.Length - 1; record >= 0; record--)
	{
		// A revive below can respawn a player, whose player_spawn drops rows.
		if (record >= g_Markers.Length)
		{
			continue;
		}
		int markerRef = g_Markers.Get(record, Rec_Marker);
		int marker = EntRefToEntIndex(markerRef);
		if (marker == INVALID_ENT_REFERENCE)
		{
			Markers_Erase(record);
			continue;
		}
		int owner = Markers_Owner(marker, g_Markers.Get(record, Rec_Owner));
		g_Markers.Set(record, owner, Rec_Owner);
		if (owner < 1 || owner > MaxClients || !IsClientInGame(owner) || IsPlayerAlive(owner))
		{
			// Back up some other way (respawn wave, Reanimator): never twice.
			Markers_Remove(record);
			continue;
		}

		int helpers[MAXPLAYERS];
		int helperCount = Tick_Helpers(owner, marker, helpers);
		if (Hold_Tick(owner, marker, helperCount > 0))
		{
			// Their respawn waited long enough: player_spawn removed the marker.
			continue;
		}
		if (helperCount == 0)
		{
			Prompt_Stop(owner);
			Beam_Stop(record);
			float expires = view_as<float>(g_Markers.Get(record, Rec_Expires));
			// Lifetime ends only while nobody is reviving, a Medic from further away included (#3878).
			int medics[MAXPLAYERS];
			if (expires > 0.0 && now >= expires && Markers_IsOwn(marker)
				&& Tick_Paid(owner, marker, helpers, 0, medics) == 0)
			{
				Markers_Remove(record);
			}
			continue;
		}

		Prompt_Start(owner, marker);
		Beam_Update(record, marker, helpers[0]);
		if (Native_Available() && Tick_Native(record, markerRef, marker, owner, helpers, helperCount))
		{
			continue;
		}
		Tick_Fallback(record, marker, owner, helpers, helperCount);
	}
}

/** Living humans of the owner's team within titan_revive_radius of the marker. */
static int Tick_Helpers(int owner, int marker, int helpers[MAXPLAYERS])
{
	float origin[3];
	GetEntPropVector(marker, Prop_Send, "m_vecOrigin", origin);
	float radius = g_cvRadius.FloatValue;
	float maxDistance = radius * radius;
	int team = GetClientTeam(owner);
	int count = 0;
	for (int client = 1; client <= MaxClients && count < MAXPLAYERS; client++)
	{
		if (client == owner || !Revives_IsHuman(client) || !IsPlayerAlive(client) || GetClientTeam(client) != team)
		{
			continue;
		}
		float position[3];
		GetClientAbsOrigin(client, position);
		if (GetVectorDistance(position, origin, true) <= maxDistance)
		{
			helpers[count++] = client;
		}
	}
	return count;
}

/**
 * Everybody who gets the reward: `first` (0 = nobody), the helpers at the marker, and each Medic whose beam heals it
 * from further away.
 */
static int Tick_Paid(int owner, int marker, const int[] helpers, int helperCount, int paid[MAXPLAYERS], int first = 0)
{
	int count = 0;
	if (Revives_IsHuman(first))
	{
		paid[count++] = first;
	}
	for (int index = 0; index < helperCount && count < MAXPLAYERS; index++)
	{
		if (helpers[index] != first)
		{
			paid[count++] = helpers[index];
		}
	}
	int atMarker = count;
	int team = GetClientTeam(owner);
	for (int client = 1; client <= MaxClients && count < MAXPLAYERS; client++)
	{
		if (client == owner || !Revives_IsHuman(client) || !IsPlayerAlive(client) || GetClientTeam(client) != team
			|| !Box_ShownByTF2(client, marker))
		{
			continue;
		}
		bool there = false;
		for (int index = 0; index < atMarker && !there; index++)
		{
			there = paid[index] == client;
		}
		if (!there)
		{
			paid[count++] = client;
		}
	}
	return count;
}

/**
 * player_spawn, while the marker still stands: a full one that Tick_Native did not fill was finished by a Medic's beam.
 * TF2 sends revive_player_complete for that Medic only, so the others get theirs here, and all get the reward.
 */
void Tick_MedicRevive(int owner)
{
	int marker = g_bActive && !s_bTickHeals ? Markers_FindForOwner(owner) : -1;
	if (marker == -1 || Markers_GetHealth(marker) < Markers_GetMaxHealth(marker))
	{
		return;
	}
	int medic = Native_Reviver(marker);
	if (medic < 1 || medic > MaxClients)
	{
		return;
	}
	int helpers[MAXPLAYERS];
	int paid[MAXPLAYERS];
	int helperCount = Tick_Helpers(owner, marker, helpers);
	int paidCount = Tick_Paid(owner, marker, helpers, helperCount, paid, medic);
	if (paidCount == 0)
	{
		return; // a bot did it alone
	}
	for (int index = 0; index < paidCount; index++)
	{
		if (paid[index] != medic)
		{
			Tick_CompleteEvent(owner, paid[index]);
		}
	}
	Tick_Reward(owner, paid, paidCount);
}

/** The share of a whole revive one helper adds in one tick: titan_revive_seconds alone. */
static float Tick_Share()
{
	float seconds = g_cvSeconds.FloatValue;
	return REVIVE_TICK / (seconds < REVIVE_TICK ? REVIVE_TICK : seconds);
}

/**
 * One native heal per helper, credited to each in turn, so TF2 does the
 * revive (screen, sound, teleport, one revive_player_complete). False hands
 * this tick to the plugin heal (Native_Disable was called).
 */
static bool Tick_Native(int record, int markerRef, int marker, int owner, const int[] helpers, int helperCount)
{
	int markerMax = Markers_GetMaxHealth(marker);
	if (markerMax <= 0)
	{
		return false;
	}
	float heal = float(markerMax) * Tick_Share();
	int healthBefore = Markers_GetHealth(marker);
	int paid[MAXPLAYERS];
	int paidCount = Tick_Paid(owner, marker, helpers, helperCount, paid);
	int finisher = -1;
	for (int index = 0; index < helperCount; index++)
	{
		int helper = helpers[index];
		Tick_ObserveHelper(owner, helper);
		s_bTickHeals = true;
		bool healed = Native_AddHealth(marker, helper, heal);
		s_bTickHeals = false;
		if (!healed)
		{
			Native_Disable("could not set the CTFReviveMarker reviver handle");
			return false;
		}
		if (IsPlayerAlive(owner))
		{
			finisher = helper;
			break;
		}
	}
	if (finisher != -1)
	{
		// TF2 sent revive_player_complete for the finisher only: the others get one too.
		for (int index = 0; index < paidCount; index++)
		{
			if (paid[index] != finisher)
			{
				Tick_CompleteEvent(owner, paid[index]);
			}
		}
		// TF2 removes the marker itself; OnEntityDestroyed may already have dropped the row.
		Markers_ForgetRef(markerRef);
		g_bPrompted[owner] = false;
		Tick_Reward(owner, paid, paidCount);
		return true;
	}
	// No handle to a helper who may leave stays behind.
	Native_SetReviver(marker, -1);
	int health = Markers_GetHealth(marker);
	if (heal * float(helperCount) >= 1.0)
	{
		g_iNativeStalls = health > healthBefore ? 0 : g_iNativeStalls + 1;
	}
	if (g_iNativeStalls < REVIVE_NATIVE_STALL_TICKS)
	{
		Hud_Show(owner, marker, helpers, helperCount, health, markerMax);
		return true;
	}
	Native_Disable("CTFReviveMarker::AddMarkerHealth did not raise the marker health");
	g_Markers.Set(record, float(health), Rec_Progress);
	return false;
}

/** The plugin heal: fills the marker, then respawns the player on it. */
static void Tick_Fallback(int record, int marker, int owner, const int[] helpers, int helperCount)
{
	int markerMax = Markers_GetMaxHealth(marker);
	if (markerMax <= 0)
	{
		markerMax = Markers_DefaultMaxHealth(owner);
		Markers_SetMaxHealth(marker, markerMax);
	}
	float progress = view_as<float>(g_Markers.Get(record, Rec_Progress));
	int health = Markers_GetHealth(marker);
	if (progress < float(health))
	{
		progress = float(health);
	}
	progress += float(markerMax) * Tick_Share() * float(helperCount);
	if (progress < float(markerMax))
	{
		g_Markers.Set(record, progress, Rec_Progress);
		Markers_SetHealth(marker, RoundToFloor(progress));
		Hud_Show(owner, marker, helpers, helperCount, RoundToFloor(progress), markerMax);
		return;
	}

	int paid[MAXPLAYERS];
	int paidCount = Tick_Paid(owner, marker, helpers, helperCount, paid);
	float origin[3];
	GetEntPropVector(marker, Prop_Send, "m_vecOrigin", origin);
	// The row and marker go first: the respawn fires player_spawn.
	Markers_Erase(record);
	Native_SetReviver(marker, -1);
	// Full, so player_spawn sees a finished revive (Hold_OnSpawn).
	Markers_SetHealth(marker, markerMax);
	AcceptEntityInput(marker, "Kill");
	g_bPrompted[owner] = false;
	TF2_RespawnPlayer(owner);
	if (!IsPlayerAlive(owner))
	{
		return;
	}
	Tick_FitPlace(owner, helpers[0], origin);
	TeleportEntity(owner, origin, NULL_VECTOR, NULL_VECTOR);
	int maxHealth = GetEntProp(owner, Prop_Data, "m_iMaxHealth");
	if (maxHealth > 0)
	{
		SetEntityHealth(owner, maxHealth);
	}
	EmitGameSoundToAll("MVM.PlayerRevived", owner);
	for (int index = 0; index < paidCount; index++)
	{
		Tick_CompleteEvent(owner, paid[index]);
	}
	Tick_Reward(owner, paid, paidCount);
}

/** As TF2 does it: no room for a standing player at the marker (they died ducked) puts them where the helper stands. */
static void Tick_FitPlace(int owner, int helper, float place[3])
{
	float mins[3], maxs[3];
	GetClientMins(owner, mins);
	GetClientMaxs(owner, maxs);
	TR_TraceHullFilter(place, place, mins, maxs, MASK_PLAYERSOLID, Tick_IsInTheWay, GetClientTeam(owner));
	if (TR_DidHit())
	{
		GetClientAbsOrigin(helper, place);
	}
}

/** Teammates walk through each other, and everybody through what the fallen dropped. */
public bool Tick_IsInTheWay(int entity, int contentsMask, any team)
{
	if (entity > 0 && entity <= MaxClients)
	{
		return GetClientTeam(entity) != team;
	}
	if (entity < 1)
	{
		return true;
	}
	switch (GetEntProp(entity, Prop_Data, "m_CollisionGroup"))
	{
		// debris such as ammo packs (1-3), weapons (11), projectiles (13, 20, 24, 27) and shields (23)
		case 1, 2, 3, 11, 13, 20, 23, 24, 27:
		{
			return false;
		}
	}
	return true;
}

/** A dead player who spectates watches the helper reviving them (as for a Medic). */
static void Tick_ObserveHelper(int owner, int helper)
{
	if (!HasEntProp(owner, Prop_Send, "m_iObserverMode") || GetEntProp(owner, Prop_Send, "m_iObserverMode") <= 2)
	{
		return;
	}
	if (HasEntProp(owner, Prop_Send, "m_hObserverTarget"))
	{
		SetEntPropEnt(owner, Prop_Send, "m_hObserverTarget", helper);
	}
}

/** TF2's revive event for one helper: titan-law counts it (revive_player). None for a self kill (#6411). */
static void Tick_CompleteEvent(int owner, int helper)
{
	if (g_bSelfKill[owner])
	{
		return;
	}
	Event complete = CreateEvent("revive_player_complete", true);
	if (complete != null)
	{
		complete.SetInt("entindex", helper);
		complete.Fire();
	}
}

/** Chat lines with styled names (#747) and base XP `xp:revive` for each helper, no XP for a self kill (#6411). */
static void Tick_Reward(int owner, const int[] helpers, int helperCount)
{
	bool xp = !g_bSelfKill[owner]
		&& GetFeatureStatus(FeatureType_Native, "TitanEconomy_AwardXP") == FeatureStatus_Available;
	char ownerName[TITAN_CHAT_NAME_BYTES];
	char helperName[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(owner, ownerName, sizeof(ownerName));
	for (int index = 0; index < helperCount; index++)
	{
		int helper = helpers[index];
		if (!Revives_IsHuman(helper))
		{
			continue;
		}
		Titan_PrintNamed(helper, "\x01" ... TITAN_COLOR_DEFAULT ... "You got %s back up", ownerName);
		if (xp)
		{
			TitanEconomy_AwardXP(helper, REVIVE_XP_MILLI, "revive");
		}
	}
	if (!Revives_IsHuman(owner) || !Revives_IsHuman(helpers[0]))
	{
		return;
	}
	TitanChat_StyledName(helpers[0], helperName, sizeof(helperName));
	if (helperCount > 1)
	{
		Titan_PrintNamed(owner, "\x01" ... TITAN_COLOR_DEFAULT ... "%s and %d more got you back up", helperName, helperCount - 1);
	}
	else
	{
		Titan_PrintNamed(owner, "\x01" ... TITAN_COLOR_DEFAULT ... "%s got you back up", helperName);
	}
}
