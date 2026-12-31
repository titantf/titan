// titan-server: a bow never takes one of its own arrows for a stickybomb (titantf/titan#6316).
//
// The Huntsman is a stickybomb launcher in TF2's code. A stickybomb launcher keeps a list of what it shot, and at eight
// it sets off the oldest one: it writes the time over that one's detonation time. An arrow has the number of its weapon
// there. So when a bow shoots its ninth arrow while the first one still flies, that arrow gets a number like 1150844805,
// and when it hits somebody TF2 looks up its damage type far outside of the list and the server crashes. On 31 Dec 2026
// this stopped a Machine Attacks server two seconds into a wave. Only a bow with more attack speed is fast enough.
//
// So before a bow keeps a new arrow, its list is emptied. TF2 has no other use for it on a bow.

/** From m_iPipebombCount to the list's place for how many it has room for, and to its size (CUtlVector, 32 bits). */
#define ARROWS_ROOM 8
#define ARROWS_SIZE 16

static bool s_bArrowsLogged;

void Arrows_Init()
{
	LogMessage("Arrows: a bow keeps no list of its arrows, a fast one cannot crash the server (#6316)");
}

void Arrows_OnEntityCreated(int entity, const char[] classname)
{
	if (entity > MaxClients && StrEqual(classname, "tf_projectile_arrow"))
	{
		// TF2 adds the arrow to the list right after its spawn.
		SDKHook(entity, SDKHook_SpawnPost, Arrows_OnSpawnPost);
	}
}

public void Arrows_OnSpawnPost(int entity)
{
	int owner = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	if (owner < 1 || owner > MaxClients || !IsClientInGame(owner))
	{
		return;
	}
	int weapon = GetEntPropEnt(owner, Prop_Send, "m_hActiveWeapon");
	if (weapon != -1 && HasEntProp(weapon, Prop_Send, "m_iPipebombCount"))
	{
		Arrows_Forget(weapon);
	}
}

/** Empties the list. False when it is not where it should be: then nothing is written. */
bool Arrows_Forget(int weapon)
{
	int at = GetEntSendPropOffs(weapon, "m_iPipebombCount", true);
	int count = GetEntData(weapon, at);
	int size = GetEntData(weapon, at + ARROWS_SIZE);
	if (at <= 0 || size != count || size < 0 || size > GetEntData(weapon, at + ARROWS_ROOM))
	{
		if (!s_bArrowsLogged)
		{
			s_bArrowsLogged = true;
			LogError("Arrows: the list of a bow is not where it was (count %d, size %d), a fast bow can crash the server again (#6316)", count, size);
		}
		return false;
	}
	if (size > 0)
	{
		SetEntData(weapon, at + ARROWS_SIZE, 0);
		SetEntData(weapon, at, 0, _, true);
	}
	return true;
}
