# PR #367: wallet signing network guard, independent review

- **Reviewer:** Kilo (independent QA, not the author)
- **Date:** 2026-12-25
- **Code reviewed:** `e76350480800fc2ef1f5573f8c403fd7cabf9dfe`
- **Reviewer's verdict:** "No bypass found", and "My review supports clearing the guard."
- **Recorded as:** PASS, by the lead (who is also the author). The reviewer did not use that word.
- **Method:** reading of the commit and its tests. The reviewer did not run the tests and used no wallet.

## Questions and answers

| Question | Answer |
|---|---|
| Can a signature or a submitted transaction skip `assertServerNetwork`? | No route found. `algorand.ts` is the only client module that signs or submits, and all four signing functions use the guarded signer. Atomic purchase, batches and sign-in go through them. |
| Does it refuse when the server is silent, omits `chain` or sends `null`? | Yes, in all three cases. Each has a test. |
| Can a group carry one foreign transaction through? | No. One foreign member refuses the whole group, in the client and in the local test signer. |
| Does `/api/dev/tools/sign` refuse a foreign transaction by itself? | Yes, before any signature. |
| Can a stale or wrong status answer let one through? | Not from a cache: the client asks for every signature, and a server process starts without an answer. |

## Accepted limits

- The configured game server is the trust anchor. If that server lies about its chain, the guard has nothing else to compare with.
- Each signature adds one status request, with a 10 s limit. No answer means no signature.
- Server-side treasury keys are outside this guard.

## Author's evidence (not independent)

- Live run on a disposable LocalNet game: 7 of 7 checks passed. The page on the wrong network signed 0 and sent 0; on the right network the ASCEND opt-in was confirmed.
- Real wallet apps have not been tested.
