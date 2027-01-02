// titan-robotweapons: TF2's own dropped copy of a custom weapon (#894). When a
// player dies or swaps their weapon for one on the ground, TF2 drops what they had,
// custom weapons too. That copy is removed, so there is only ever one: after a swap the
// robot weapon itself lies there (hold.sp), a loadout weapon comes back with the next
// resupply (loadout.sp), and a borrowed one is home with its owner (lend.sp, #7016).

#define ROBOTHOLD_COPY_RANGE      250.0
#define ROBOTHOLD_COPY_SECONDS    1.5

/* Where a player with a custom weapon died, and the borrowed ones they had (item number, 0 = none). */
static float s_fDeathPos[MAXPLAYERS + 1][3];
static float s_fDeathAt[MAXPLAYERS + 1];
static int s_iDeathLent[(MAXPLAYERS + 1) * TITAN_FOUND_SLOTS];

void Tf2Copies_Start()
{
	HookEvent("player_death", Hold_OnPlayerDeath);
	HookEvent("teamplay_round_start", Hold_OnRoundStart, EventHookMode_PostNoCopy);
}

void Tf2Copies_Forget(int client)
{
	s_fDeathAt[client] = 0.0;
}

/** The slot of the player's robot weapon with this item number, for the class they play now; -1 for none. */
static int Hold_SlotOfItem(int client, int defindex)
{
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (Hold_Fits(client, slot) && g_Held[TitanFound_At(client, slot)].defindex == defindex)
		{
			return slot;
		}
	}
	return -1;
}

/** A player who died near `pos` a moment ago had borrowed this weapon. */
static bool Tf2Copies_WasLent(int client, int defindex)
{
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (s_iDeathLent[TitanFound_At(client, slot)] == defindex)
		{
			return true;
		}
	}
	return false;
}

public void Hold_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (Hold_HasAny(victim) || Loadout_HasGiven(victim))
	{
		TitanHands_Rest(victim);
		GetClientAbsOrigin(victim, s_fDeathPos[victim]);
		s_fDeathAt[victim] = GetGameTime();
		if ((event.GetInt("death_flags") & 32) == 0) // not a Spy's fake death
		{
			for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
			{
				int at = TitanFound_At(victim, slot);
				s_iDeathLent[at] = Hold_Has(victim, slot) && Lend_IsBorrowed(victim, g_Held[at]) ? g_Held[at].defindex : 0;
				if (s_iDeathLent[at] != 0)
				{
					Lend_GiveBack(victim, slot, "you died");
				}
			}
		}
		Copies_Report(victim);
	}
}

/** A new round: the hands start at the player's own size; they grow again while the weapon is out. */
public void Hold_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		TitanHands_Rest(client);
	}
}

void Hold_OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "tf_dropped_weapon"))
	{
		SDKHook(entity, SDKHook_SpawnPost, Hold_OnDroppedSpawn);
	}
}

public void Hold_OnDroppedSpawn(int entity)
{
	RequestFrame(Hold_CheckDropped, EntIndexToEntRef(entity));
}

/** TF2's dropped copy of a robot weapon or a loadout weapon (its holder died or swapped it away near here) goes. */
public void Hold_CheckDropped(any ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity == INVALID_ENT_REFERENCE || !HasEntProp(entity, Prop_Send, "m_iItemDefinitionIndex"))
	{
		return;
	}
	int defindex = GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex");
	float pos[3], at[3];
	GetEntPropVector(entity, Prop_Send, "m_vecOrigin", pos);
	float now = GetGameTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		bool died = s_fDeathAt[client] > 0.0 && now - s_fDeathAt[client] <= ROBOTHOLD_COPY_SECONDS
			&& GetVectorDistance(pos, s_fDeathPos[client]) <= ROBOTHOLD_COPY_RANGE;
		if (died && Tf2Copies_WasLent(client, defindex))
		{
			RemoveEntity(entity);
			return;
		}
		int slot = Hold_SlotOfItem(client, defindex);
		bool held = slot != -1;
		if (!held)
		{
			slot = RobotWeapons_IsHuman(client) ? Loadout_SlotOfItem(client, defindex) : -1;
		}
		if (slot == -1)
		{
			continue;
		}
		int weapon = held ? Hold_Weapon(client, slot) : Loadout_Weapon(client, slot);
		// Not one that could not be made again: then this lies here from somebody else.
		bool had = !held || Hold_WasMade(client, slot);
		bool swapped = had && IsPlayerAlive(client) && (weapon == -1 || GetEntPropEnt(weapon, Prop_Send, "m_hOwnerEntity") != client);
		GetClientAbsOrigin(client, at);
		if (died || (swapped && GetVectorDistance(pos, at) <= ROBOTHOLD_COPY_RANGE))
		{
			RemoveEntity(entity);
			if (!died && !held)
			{
				Loadout_OnSlotTaken(client, slot);
			}
			else if (!died && !Hold_IsBreaking(client, slot))
			{
				Hold_ToGround(client, slot);
			}
			return;
		}
	}
}
