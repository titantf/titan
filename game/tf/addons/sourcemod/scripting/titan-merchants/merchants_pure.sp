// titan-merchants: the rules that need no game, tested by
// tests/test-titan-merchants.sp.

#define MERCHANT_REACH 120.0       // units from his feet to yours
#define MERCHANT_REACH_UP 80.0     // and up or down: stairs, a crate
#define MERCHANT_AIM 0.85          // about 30 degrees to either side
#define MERCHANT_AIM_PITCH 60.0    // not at the sky or at your feet
#define MERCHANT_POKES 5           // in a row, for the easter egg
#define MERCHANT_POKE_SECONDS 15.0 // from one to the next

/**
 * May merchants stand here? Never in Mann vs. Machine. `mode` is the id of
 * titan-modes, "" for a map without a mode, which `list` calls "normal".
 */
bool Merchants_ModeOk(bool mvm, const char[] mode, const char[] list)
{
	if (mvm)
	{
		return false;
	}
	char all[512], one[72];
	FormatEx(all, sizeof(all), " %s ", list);
	FormatEx(one, sizeof(one), " %s ", mode[0] == '\0' ? "normal" : mode);
	return StrContains(all, one, false) != -1;
}

/** Does a player at `feet` with these eye angles stand near him and look at him? */
bool Merchants_Aims(const float feet[3], const float angles[3], const float him[3])
{
	float up = him[2] - feet[2];
	if (up > MERCHANT_REACH_UP || up < -MERCHANT_REACH_UP
		|| angles[0] > MERCHANT_AIM_PITCH || angles[0] < -MERCHANT_AIM_PITCH)
	{
		return false;
	}
	float way[3], flat[3], look[3];
	way[0] = him[0] - feet[0];
	way[1] = him[1] - feet[1];
	float far = NormalizeVector(way, way);
	if (far > MERCHANT_REACH)
	{
		return false;
	}
	if (far < 24.0)
	{
		return true; // inside him: he has no collision
	}
	flat[1] = angles[1];
	GetAngleVectors(flat, look, NULL_VECTOR, NULL_VECTOR);
	return GetVectorDotProduct(look, way) >= MERCHANT_AIM;
}

/**
 * One more poke, `since` seconds after the last one. True when it is the last
 * of a row: his easter egg turns on, or off again.
 */
bool Merchants_Poke(int &pokes, float since)
{
	if (since > MERCHANT_POKE_SECONDS)
	{
		pokes = 0;
	}
	if (++pokes < MERCHANT_POKES)
	{
		return false;
	}
	pokes = 0;
	return true;
}

/** The stock weapon of a slot, "" when he has none there. */
void Merchants_Weapon(const char[] who, const char[] slot, char[] model, int maxlen)
{
	model[0] = '\0';
	if (StrEqual(who, "engineer"))
	{
		strcopy(model, maxlen, StrEqual(slot, "melee")
			? "models/weapons/c_models/c_wrench/c_wrench.mdl" : "models/weapons/c_models/c_shotgun/c_shotgun.mdl");
	}
	else if (StrEqual(who, "spy") && StrEqual(slot, "melee"))
	{
		strcopy(model, maxlen, "models/weapons/c_models/c_knife/c_knife.mdl");
	}
	else if (StrEqual(who, "sniper") && StrEqual(slot, "primary"))
	{
		strcopy(model, maxlen, "models/weapons/c_models/c_sniperrifle/c_sniperrifle.mdl");
	}
	else if (StrEqual(who, "sniper") && StrEqual(slot, "secondary"))
	{
		strcopy(model, maxlen, "models/weapons/c_models/urinejar.mdl");
	}
}
