// A spawn point in a trigger_push that is on: who spawns there is pushed off it and drops into the map (the boss of
// vsh_manncohq_v14, from a ledge 10,000 units up), so nobody walks from there (titantf/titan#3707).
::Pushed <- function(spawn)
{
	local push = null, at = spawn.GetOrigin()
	while (push = Entities.FindByClassname(push, "trigger_push"))
	{
		if (NetProps.GetPropBool(push, "m_bDisabled")) continue
		local low = push.GetOrigin() + push.GetBoundingMins(), high = push.GetOrigin() + push.GetBoundingMaxs()
		if (at.x < low.x || at.y < low.y || at.z < low.z) continue
		if (at.x > high.x || at.y > high.y || at.z > high.z) continue
		return true
	}
	return false
}
