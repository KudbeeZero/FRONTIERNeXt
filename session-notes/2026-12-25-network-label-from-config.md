# Network label from the server's configuration (2026-12-25)

## Problem
Gameplay audit finding F3 (QA, live API on LocalNet): `GET /api/economics` answered
`network: "Algorand TestNet"` while the server ran `ALGORAND_NETWORK=localnet`, and the transaction
toast said "Action recorded on Algorand TestNet" on every network. Both were literals
(`server/routes.ts` economics route; `client/src/hooks/useBlockchainActions.ts` `signGameAction`).
The rest of the client already used `networkName()` / `useNetworkName()`.

## Change
- `shared/networkName.ts` (new): `networkName()` moved here from `client/src/lib/purchaseMode.ts`
  (re-exported there, behaviour unchanged) plus `algorandNetworkLabel()`.
- `server/routes.ts`: the economics route reports `algorandNetworkLabel(process.env.ALGORAND_NETWORK)`.
- `client/src/hooks/useBlockchainActions.ts`: the toast uses the hook's server-reported `network`
  (and `network` joins `signGameAction`'s dependency list).

## Evidence
- Failing first: the guard (`script/guards/networkLabelHardcoded.spec.ts`, 2 tests) failed on `main`
  for both files; `shared/networkName.spec.ts` (4 tests) failed (module missing). After: 6/6.
- Existing client tests that use the helper (`purchaseMode.test.ts`, `TopBar.test.tsx`,
  `ParcelHUD.test.tsx`): 6/6. Typecheck clean.

## Limits
Unset `ALGORAND_NETWORK` still reads as TestNet (the server's own default). Other TestNet wording
(curriculum, missions, landing roadmap) is about the TestNet phase, not the running network, and is
unchanged.
