# Closed game servers

These servers are closed, not deleted: the machine is stopped and deallocated in Azure, and its disk,
address and network settings are kept. No player came to them (titantf/titan#1565).

| Machine | Server | Azure | Closed |
| --- | --- | --- | --- |
| `titan-mvm-us-1` | titan.tf US, MvM x1000 | eastus, Standard_D4as_v7, 40 GB disk | 23 Dec 2026 |
| `titan-mm-us-1` | titan.tf US, Machine Attacks | eastus, Standard_D2as_v7, 64 GB disk | 23 Dec 2026 |

While a server is closed:

- Its row in the server registry (titan.tf/admin/servers) is hidden, so the site, the launcher, the chat
  relay and the status check leave it out.
- It is not in `apps/server/src/services/servers/game-machines.ts`, so no cost is counted for it.
- Plugin releases need no change: each server fetches its own (`plugin-pull@`), so a closed one just
  stays behind. Checks and roll-outs by hand must not count it.

## Bring one back

1. Start the machine in Azure. The game server starts with it and fetches the newest plugin release by itself.
2. The code and the settings in `/srv/titan` do not update by themselves: run `setup.sh` from the current
   `main` ([README.md](README.md)), and compare `/srv/titan/PATCHES` with a server that stayed open for map
   and mission changes made since it closed.
3. In titan.tf/admin/servers, edit the hidden row and show it again. Its plugin token still works.
4. Add the machine to `game-machines.ts` again and take it out of the table above.
5. Join it once and check the name, the map and the plugin list.
