// Mannpower runes dropped by supply drops and chests (legacy titan/stock/rune.sp,
// only the parts the supply features use).

#define RUNE_TYPES 12

static const char g_sRuneModels[RUNE_TYPES][] =
{
	"models/pickups/pickup_powerup_strength.mdl",
	"models/pickups/pickup_powerup_haste.mdl",
	"models/pickups/pickup_powerup_regen.mdl",
	"models/pickups/pickup_powerup_defense.mdl",
	"models/pickups/pickup_powerup_vampire.mdl",
	"models/pickups/pickup_powerup_reflect.mdl",
	"models/pickups/pickup_powerup_precision.mdl",
	"models/pickups/pickup_powerup_agility.mdl",
	"models/pickups/pickup_powerup_knockout.mdl",
	"models/pickups/pickup_powerup_king.mdl",
	"models/pickups/pickup_powerup_plague.mdl",
	"models/pickups/pickup_powerup_supernova.mdl"
};

void Runes_Precache()
{
	for (int i = 0; i < RUNE_TYPES; i++)
	{
		PrecacheModel(g_sRuneModels[i]);
	}
}

/** A random rune at `pos` that disappears after `lifetime` (legacy MakeRune + SetRuneKillTime). */
void Runes_Make(const float pos[3], float lifetime)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int rune = CreateEntityByName("item_powerup_rune");
	if (!Titan_IsValidEnt(rune))
	{
		return;
	}
	int type = GetRandomInt(0, RUNE_TYPES - 1);
	TeleportEntity(rune, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(rune);
	SetEntityModel(rune, g_sRuneModels[type]);
	int offset = FindDataMapInfo(rune, "m_iszModel");
	if (offset > 0)
	{
		SetEntData(rune, offset + 24, type);
		SetEntDataFloat(rune, offset + 32, lifetime);
	}
}

/** Legacy supply drop destruction: one rune, a second (1/2) and a third (1/3) nearby. */
void Runes_Scatter(const float origin[3])
{
	float pos[3];
	pos = origin;
	Runes_Make(pos, 30.0);
	for (int odds = 2; odds <= 3; odds++)
	{
		pos[0] += GetRandomFloat(-360.0, 360.0);
		pos[1] += GetRandomFloat(-360.0, 360.0);
		pos[2] += GetRandomFloat(10.0, 50.0);
		if (GetRandomInt(1, odds) == 1)
		{
			Runes_Make(pos, 30.0);
		}
	}
}
