# Private alpha: security checklist

| Check | State |
|---|---|
| Every game request needs a signed-in, active tester | Tested (server and database tests; local production build) |
| One invitation makes one account, also under simultaneous use | Tested |
| A tester cannot act for, or open the base of, another | Tested on the local production build |
| Another tester's stores are not visible | Tested on the local production build |
| A trade settles once when accepted three times at once | Tested on the local production build |
| Switching off or a new key ends older sessions and live connections | Session part tested; live connections untested end to end |
| Developer tools, wallet sign-in, betting, NFT delivery closed | Tested |
| Engineering pages closed and left out of the build | Path rule tested; new build not yet checked |
| No blockchain key; the server refuses foreign secrets | Tested |
| Image holds no `.env`, history, databases or story recordings | Rules written; image not built yet |
| Dependencies | 0 critical, 6 high, 10 moderate, 3 low remain; each needs a larger upgrade |
| Independent review by Kilo | **Pending** |
| Hosted address checked | **Pending**: nothing is deployed |
