# Maps on hold

A map on the hold list (titantf/titan#1453) does not load on any server. `changelevel`, `map`, `sm_map`,
`sm_setnextmap`, `sm_votemap`, `sm_nominate` and `sm_nextmap` answer "This map is on hold because ...",
and the rotation and the votes skip it. The site's consoles and map pools refuse it with the same
message, and a pool that still has the map is sent to its server without it.

The list is in two files, because a game server gets only compiled plugins at a map change:
`plugins/titan-mapfetch/held.sp` and `packages/contracts/src/held-maps.ts`. Add the map and the reason to
both to hold it, delete it from both to lift the hold. The new list loads at each server's next map
change. A test fails when the two differ. A Workshop map needs two entries: `workshop_<id>`, its name in
pools and vote lists, and the map's own name. For a test of a held map on an empty test server, run
`sm plugins unload titan-mapfetch` there first.

To let **one** server play a held map again for a watched trial, write the map's name in
`tf/addons/sourcemod/configs/titan-map-trial.txt` on that server and add the map to that server's map
cycle. The hold and `missions-pulled.txt` skip it there from the next map change; every other server and the
site keep the hold. To end the trial, delete the file and the map cycle line.

```bash
grep -h 'maps on hold:' tf/addons/sourcemod/logs/L*.log | tail -1   # the list this server loaded
```
