# Treasury signing, approvals and agent security for a small Algorand game team: options and costs

Checked: 2026-12-30. Research only; no accounts opened, nothing bought, no transactions signed, no key material handled, no repository files changed.

Prices are as shown on the cited pages on the check date unless marked otherwise. Aggregator figures are labelled as such. Anything I could not verify is marked **unverified**. Where a vendor does not publish a price, that is stated, not estimated.

## Summary comparison (monthly and one-time, USD)

| Option | One-time | Monthly (published) | Protects against | Does not protect against |
|---|---|---|---|---|
| Native Algorand multisig, signers on separate hardware or wallets | Hardware if used (Ledger Nano range about $79 per aggregator, unverified current) | $0 protocol fee; on-chain fees only (not quantified on source page) | A single stolen key; app or server compromise (app holds no key) | Lost or compromised signer above threshold; no spending limits or policy; no alerts; quantum risk on curve-point addresses |
| Pera Shared Accounts (approval queue on native multisig) | $0 published | No Pera fee found on support page (this is not a claim the feature is free) | Same as native multisig, plus a mobile approval flow | Same as native multisig; relies on Pera relay and wallet security; no published SLA |
| AWS KMS as one signer (Ed25519 via KMS) | $0 | $1.00 per key per month, prorated (AWS page) plus signing requests (ECC example $0.15 per 10,000; Ed25519 rate **unverified**) | Private key never leaves KMS; IAM-scoped sign permission; CloudTrail audit | Whoever can call Sign can spend; KMS does not check business rules; the signer is online |
| Google Cloud KMS (software or HSM key) | $0 | Software about $0.06 per key version per month; HSM about $1.00 per month (computed from hourly rate); $0.03 per 10,000 operations (page) | Same class as AWS KMS | Ed25519 support not confirmed on the pricing page; same policy gap |
| Fireblocks | Custom | Essentials about $999 per month (aggregator); custom plans from $18,000 to $36,000 per year (aggregators disagree) | Enterprise policy engine, approvals, MPC | Price is far above a small team budget; Algorand coverage **unverified** |
| BitGo | Custom | About 5 bps per month on balances above $100,000 (aggregator); a $1 million minimum is also reported (conflict) | Custodial controls | Custodian risk; minimums conflict; Algorand coverage **unverified** |
| Anchorage Digital | Custom | Negotiated; one aggregator cites a $500,000 minimum commitment (unclear if a floor) | Institutional custody | Not priced for a small team |
| Coinbase custody | Custom | **Unverified**: the pricing page returned HTTP 403 to my fetch | Not checked | Not checked |

No enterprise option I found has a published tier near a few dollars per month. The cheapest published recurring line in the enterprise group is Fireblocks Dynamic at $249 per month, which is a wallet-embedding product for up to 5,000 monthly active users, not treasury custody.

---

## What do hardware signing devices cost one-time, and which ones support Algorand?

### Takeaway
Ledger lists Algorand support on its Stax, Flex and Nano range pages, but its pages show no prices. The only price found (Nano S Plus about $79) is from a third-party aggregator with no date, so treat it as unverified. Ledger's Algorand path runs through the Ledger Wallet app, and I could not confirm that Ledger hardware signs Algorand multisig transactions.

### Cited Findings
- Ledger's Algorand page links Algorand to the Ledger Stax, Ledger Flex and Ledger Nano Range. It lists no device prices, and says there is no standalone Algorand app; Algorand is managed through the Ledger Wallet app. Source: [ledger.com/algorand-wallet](https://ledger.com/algorand-wallet) (fetched 2026-12-30).
- The Ledger Algorand page states staking is available through the Ledger Wallet app and that "Rewards are not guaranteed." Source: same page.
- Finder states the Nano S Plus sells for US$79 on Ledger's official site; other listings show $59 and $94 (AUD, J.B. Hi-Fi). Source: [finder.com/ca/cryptocurrency/wallets/ledger-nano-s-plus-review](https://www.finder.com/ca/cryptocurrency/wallets/ledger-nano-s-plus-review) (search snippet, not fetched; date unknown). Price is **unverified current**.
- Notebookcheck says the Nano S Plus advertises Algorand support without staking. Source: [notebookcheck.net](https://www.notebookcheck.net/The-new-Ledger-Nano-S-Plus-crypto-hardware-wallet-offers-most-Nano-X-features-on-the-cheap.613073.0.html) (search snippet).
- A community Algorand app built by Zondax exists for Nano S, S Plus and X; its maintainers say not to use it in production. Source: [github.com/Zondax/ledger-algorand](https://github.com/Zondax/ledger-algorand) (search snippet, not fetched).
- Lute's extension lists "Ledger hardware wallets" and "Multi-Sig accounts" as features, but the listing does not say the two work together. Source: [Lute on Chrome Web Store](https://chromewebstore.google.com/detail/lute/kiaoohollfkjhikdifohdckeidckokjh) (search snippet).
- A forum post says Ledger's Algorand app did not support signing anything other than transactions at the time it was written (undated). Source: [forum.algorand.co/t/signing-delegated-signatures-with-ledger/10181](https://forum.algorand.co/t/signing-delegated-signatures-with-ledger/10181) (search snippet; likely dated).

### Inferences
- Hardware cost for three devices would be roughly $180 to $300 one-time at the aggregator prices, but this depends on the unverified current price.
- Ledger's own multisig product (Ledger Multisig, October 2025) is built on the Safe protocol and launched on EVM chains; Algorand is not mentioned in the coverage I saw. Source: [theblock.co, 2025-10-24](https://www.theblock.co/news/business/2025-10-24-ledgers-new-native-multisig-rollout-sparks-criticism-over-cash-cow-fee-model-376083) (search snippet). So hardware-backed Algorand multisig likely needs a third-party wallet or a custom signer, which is a build cost, not a purchase cost.

### Gaps
- Current Ledger device prices from Ledger's own store, with dates: **unverified** (page showed none).
- Whether Ledger hardware signs Algorand multisig transactions through any wallet (Lute, Pera, Defly): **unverified**. Needs a test on a disposable TestNet account and an owner decision; not done here.
- Nano S Plus price in Ledger's own store: not verified.

---

## What does a cloud KMS charge per key per month, and can it sign Ed25519 for Algorand?

### Takeaway
AWS KMS charges $1.00 per key per month, prorated hourly, and added Ed25519 (EdDSA) signing in November 2025. Its pricing page does not list a separate Ed25519 request price. AlgoKit publishes a worked example of Ed25519 signing for Algorand with AWS KMS. Google Cloud KMS has lower software-key pricing, but I could not confirm Ed25519 support on its pricing page.

### Cited Findings
- "Each AWS KMS key that you create in AWS KMS costs $1/month (prorated hourly)." Free tier: 20,000 requests per month; asymmetric key operations are excluded from the free tier. Source: [aws.amazon.com/kms/pricing/](https://aws.amazon.com/kms/pricing/) (fetched 2026-12-30; the page shows no effective date, only "© 2026").
- The only signing rate on that page is an example for an ECC 256 key: 100,000 requests at $0.15 per 10,000. Ed25519 signing price is not listed. Source: same page.
- AWS KMS now supports Edwards-curve signing (EdDSA) with the ECC_NIST_EDWARDS25519 key type, announced 2025-11-07 and available in all Regions. Source: [aws.amazon.com/about-aws/whats-new/2025/11/aws-kms-edwards-curve-digital-signature-algorithm](https://aws.amazon.com/about-aws/whats-new/2025/11/aws-kms-edwards-curve-digital-signature-algorithm) (search snippet).
- AlgoKit's TypeScript and Python utilities include "Ed25519 Signing from AWS KMS": a RawEd25519Signer wrapping KMS, deriving the Algorand address from the KMS public key, and registering it with AlgorandClient. The Python example uses `ED25519_SHA_512` with `MessageType="RAW"`. Sources: [algorandfoundation.github.io/algokit-utils-ts/examples/signing/03-aws-kms](https://algorandfoundation.github.io/algokit-utils-ts/examples/signing/03-aws-kms) and [algorandfoundation.github.io/algokit-utils-py/examples/signing/03-aws-kms](https://algorandfoundation.github.io/algokit-utils-py/examples/signing/03-aws-kms) (search snippets; not fetched in full). I found no separate "AlgoKit KMS" package; the example is the reference.
- Google Cloud KMS: software-protected key versions about $0.06 per key version per month; HSM about $1.00 per month (my calculation from the hourly rate; the page does not state the monthly HSM figure); $0.03 per 10,000 operations for software, HSM and external keys. Admin operations are free. Prices are effective 2025-03-17. Source: [cloud.google.com/kms/pricing](https://cloud.google.com/kms/pricing) (fetched 2026-12-30).
- The Google Cloud pricing page does not mention Ed25519 (EC_SIGN_ED25519); it prices "Elliptic Curve key versions" generally. Its algorithm docs are linked from the page: [cloud.google.com/kms/docs/algorithms](https://cloud.google.com/kms/docs/algorithms) (not fetched).

### Inferences
- Minimum KMS cost for one Algorand signing key is about $1.00 per month on AWS (or about $0.06 on GCP software keys), plus fractions of a cent per signature. This is the cheapest "key never in the app" option found.
- A KMS key is a single signer. It does not make a treasury safe alone: whoever can call Sign with that key can spend. It needs IAM restriction and a policy layer (see approvals section).
- For Algorand multisig, a KMS key would be one participant. Using a KMS key as a multisig member (not just as a single-account signer) is plausible from the example pattern but **unverified**; it needs a TestNet test.

### Gaps
- Ed25519 signing request price on AWS KMS: not published on the page I fetched; **unverified**. Check the AWS Pricing Calculator before budgeting.
- Ed25519 support and price on Google Cloud KMS: **unverified**.
- Whether AWS KMS Ed25519 signatures verify under Algorand's expected format for every transaction type, including multisig subsignatures: **untested**.
- Azure Key Vault pricing and Ed25519 support: not researched.

---

## Which approval-queue or shared-account products exist for Algorand, and what do they charge?

### Takeaway
Pera Shared Accounts (added April 2026 per secondary coverage) is a native-multisig product with an approval threshold, 2 to 16 participants, and no Pera fee mentioned on its support page. It gives approval workflow but no spending limits or outflow alerts that I could confirm. No published price for an approval-queue product beyond that was found.

### Cited Findings
- Pera Shared Accounts: each shared account needs at least 2 and can have up to 16 participants; the approval threshold is set by the owners; the article uses 2-of-3 as the example. Watch accounts, Quantum Accounts and other Shared Accounts cannot be participants. Source: [support.perawallet.app/en/article/introduction-to-shared-accounts-1j0dt2g/](https://support.perawallet.app/en/article/introduction-to-shared-accounts-1j0dt2g/) (fetched 2026-12-30; page reads "Updated December 14, 2026").
- The same article does not mention any fee or subscription charged by Pera for the feature. It says the multisig address must receive ALGO to initialize on-chain, without an amount, and that multisig transactions "may incur slightly higher fees," unquantified. Source: same page.
- Pera's launch of Shared Accounts in April 2026 and its relay-based signing flow (relay collects partial signatures and broadcasts once the threshold is met) are from secondary coverage: [genfinity.io/2026/04/21/pera-wallet-shared-accounts-algorand/](https://genfinity.io/2026/04/21/pera-wallet-shared-accounts-algorand/) and [blockchain.news](https://blockchain.news/news/algorand-native-multisig-security) (search snippets; not fetched).
- Algorand's developer docs describe multisig as a protocol-native account with a threshold and ordered addresses, where repeated addresses act as weights. Source: [dev.algorand.co/concepts/accounts/multisig](https://dev.algorand.co/concepts/accounts/multisig) (fetched 2026-12-30).

### Inferences
- The cheapest approval workflow found is native multisig plus Pera Shared Accounts: no published vendor fee, one-time setup, on-chain fees only. The gap is that there is no spending limit, allow-list, or outflow alert in what I read, so these must be built.
- Shared-account approval is a human process; it does not stop an approver's device from being compromised (see failure modes).

### Gaps
- Any Pera Shared Accounts fee schedule, now or later: **not published on the page I read**; I did not infer one.
- Defly and Lute multisig workflows and fees: not verified.
- Spending limits or policy engines on Algorand multisig from any vendor: none found in this pass; **unverified**.
- Whether Pera's relay is a single point of failure or can be bypassed by signers holding keys directly: **unverified**.

---

## What do enterprise custody providers charge (minimum tiers), and is any tier near a few dollars a month?

### Takeaway
No enterprise custody tier I found is near a few dollars a month. Fireblocks starts at about $999 per month (aggregator, sources disagree on its custom minimum). BitGo's published model is basis points on assets under custody, with conflicting minimums. Anchorage is negotiated. Coinbase's pricing page could not be read. None of these are confirmed for Algorand.

### Cited Findings
- Fireblocks: "Fireblocks Pricing (November 2026): $999 a Month to Start, Custom Plans From $36,000 a Year." Source: [markaicode.com/pricing/fireblocks-pricing/](https://markaicode.com/pricing/fireblocks-pricing/) (aggregator; search snippet). A pricingsaas entry shows $699 per month for Essentials with $1 million of outbound volume, and a later change to $999 per month. Source: [pricingsaas.com/companies/fireblocks/diffs/2025Q4](https://pricingsaas.com/companies/fireblocks/diffs/2025Q4) (search snippet). Custom plan minimum: $18,000 per year in one earlier entry, $36,000 per year in another; **sources disagree**.
- Fireblocks Dynamic (embedded wallets): self-serve plans from $249 per month for up to 5,000 MAU. Source: aggregator snippet (Fireblocks site, search result [fireblocks.com/price-use-case/embedded-wallets](https://www.fireblocks.com/price-use-case/embedded-wallets)). This is a wallet-embedding product, not treasury custody.
- Fireblocks developer sandbox: the official pricing page describes a Developer Sandbox; pricingsaas reports it was replaced by a sales-gated demo request in Q1 2026. **Conflicting; unverified.**
- BitGo: official billing methodology describes an assets-under-custody fee in basis points on the average monthly USD balance, plus a contract withdrawal fee. Source: [bitgo.ae/resources/billing-methodology](https://bitgo.ae/resources/billing-methodology) (search snippet). Aggregators cite 5 bps per month on balances above $100,000, and a $1 million minimum account value for BitGo Custody. Sources conflict.
- Anchorage Digital: pricing negotiated; one aggregator says it publishes no universal custody fee schedule; another cites a $500,000 minimum commitment. Source: [costbench.com/compare/anchorage-digital-vs-bitgo/](https://costbench.com/compare/anchorage-digital-vs-bitgo/) (search snippet; the $500,000 figure is an aggregator claim and its meaning is unclear).
- Coinbase custody pricing: [coinbase.com/custody/pricing](https://www.coinbase.com/custody/pricing) returned HTTP 403 to my fetch. **Unverified.**

### Inferences
- Enterprise custody is a cost mismatch for a small game team at any published tier. If BitGo's bps model holds, a treasury under $100,000 could pay little, but I could not confirm a floor fee or Algorand coverage, so this is not a recommendation.
- Enterprise providers give policy engines and approval flows that a small team would otherwise build. That is the trade-off to weigh once the treasury size is known.

### Gaps
- Whether any of Fireblocks, BitGo or Anchorage supports Algorand treasury accounts, and at what asset coverage: **unverified** (not checked in this pass).
- Current Coinbase custody pricing: **unverified** (403).
- Any tier near a few dollars a month: **none found**.

---

## What are the documented failure modes of multisig setups (lost signer, compromised signer, unrotated keys)?

### Takeaway
Algorand's docs say rekeying a member account does not change a multisig's authorization, that signers must manage their own keys, and that closing an account clears its rekey setting. A 2025 real-world incident (Bybit, about $1.4 to $1.5 billion) traced to a compromised developer workstation at the multisig UI vendor Safe, not to the on-chain multisig design. Recovery from a lost signer is described in Algorand's docs only as "backup signers," with no procedure.

### Cited Findings
- Algorand multisig: "Rekeying an account whose address is part of a multisig does NOT affect what key needs to sign for it." The multisig itself must be rekeyed if needed. Source: [dev.algorand.co/concepts/accounts/multisig](https://dev.algorand.co/concepts/accounts/multisig) (fetched 2026-12-30).
- The same page: "Each signer must securely manage their keys," and signer keys should be isolated and used for a single purpose. It describes backup signers as "Recovery options where backup signers can help regain access if a primary key is lost," without a procedure. Source: same page.
- Quantum risk: about half of multisig addresses are also valid Ed25519 curve points, and an address that is a curve point could have its signing rights forged under a quantum attack. The page calls this not an imminent threat and offers `algokey pq check-address`. Source: same page.
- Multisig does not nest: "Multi-signature accounts cannot include other multi-signature accounts as participants." Source: same page.
- Algorand rekey docs: rekeying can cause permanent loss of control; closing an account (balance to zero) clears its rekey setting; rekeys do not chain recursively. Source: [developer.algorand.org/docs/features/accounts/rekey](https://developer.algorand.org/docs/features/accounts/rekey) (search snippet; the site notes it is the older portal, with newer docs at dev.algorand.co/concepts/accounts/rekeying).
- Bybit (21 February 2025): forensic reviews by Sygnia and Verichains traced the theft to Safe{Wallet}'s infrastructure. Safe's preliminary report (6 March) attributed it to a compromised macOS developer workstation and said no smart-contract or front-end vulnerability was found. Sygnia reported malicious JavaScript modified in Safe's S3 bucket two days before the attack. Loss figures range from $1.4 to $1.5 billion; attribution to Lazarus Group. Sources: [bleepingcomputer.com](https://www.bleepingcomputer.com/news/security/lazarus-hacked-bybit-via-a-breached-safe-wallet-developer-machine/), [cointelegraph.com/news/safe-wallet-releases-bybit-hack-post-mortem](https://cointelegraph.com/news/safe-wallet-releases-bybit-hack-post-mortem), [theblock.co](https://www.theblock.co/post/343530/lazarus-appears-to-compromise-safe-developer-machine-in-lead-up-to-1-5-billion-bybit-hack-report) (search snippets; Safe's full report not opened).
- Community forum (not official): if a multisig member's key is compromised and the multisig is not rekeyed, the compromised key can still be used. Source: [forum.algorand.co/t/how-to-rekey-wallet-accounts-from-mainnet-node-goal-cmds/9079](https://forum.algorand.co/t/how-to-rekey-wallet-accounts-from-mainnet-node-goal-cmds/9079) (search snippet, low authority).

### Inferences
- Failure modes that matter for a small team: (1) one signer loses its key and no tested recovery exists; (2) the signing UI or a dev machine is compromised so that a legitimate-looking approval is for a malicious transaction; (3) keys are never rotated and quantum-vulnerable addresses stay in use; (4) approvers rubber-stamp requests. The Bybit case is type (2): the approval screen itself was the attack surface.
- Mitigation implication: approvers should verify the decoded transaction on a device that is separate from the one that built it, and the app should never be the only display of what is being signed.

### Gaps
- Algorand's procedure for recovering a multisig after a lost signer: not found beyond "backup signers."
- Safe's full post-mortem, and whether Pera's approval UI uses a similar web front end: not read; **unverified**.
- Frequency of signer key rotation guidance for Algorand specifically: not found.

---

## How should AI or automated agents be kept from holding signing authority? (least privilege, secrets, prompt injection)

### Takeaway
OWASP's LLM and agentic guidance both point the same way: an agent should have no signing authority, and any high-impact action should be authorized outside the model by a policy layer and a human. OWASP LLM06 (Excessive Agency) explicitly recommends least privilege, human approval for high-impact actions, and authorization in downstream systems rather than in the model. Prompt injection (LLM01) is the trigger that makes excessive agency dangerous.

### Cited Findings
- OWASP LLM01 (2025) Prompt Injection ranks first in the 2025 list; an attacker can manipulate a trusted LLM through direct or indirect inputs. Source: [hackerone.com/ai/owasp-top-10-llms-2025](https://www.hackerone.com/ai/owasp-top-10-llms-2025) (search snippet, secondary; the official OWASP page was not fetched successfully in this pass).
- OWASP LLM06 (2025) Excessive Agency: root causes are excessive functionality, excessive permissions and excessive autonomy. Mitigations: "Limit the permissions that LLM extensions are granted to other systems to the minimum necessary"; "Utilise human-in-the-loop control to require a human to approve high-impact actions before they are taken"; "Implement authorization in downstream systems rather than relying on an LLM to decide if an action is allowed"; avoid open-ended tools such as shell access; use minimal OAuth scopes. Source: [genai.owasp.org/llmrisk/llm062025-excessive-agency/](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/) (fetched 2026-12-30).
- OWASP Top 10 for Agentic Applications (released December 2025, labelled 2026 edition): ASI02 is tool misuse. Least privilege alone does not cover it, because an agent can stay inside its permissions and still pick the wrong tool, pass unvalidated arguments, or chain safe tools into an unsafe sequence. The guidance centres on "least agency," capping autonomy per task. Sources: [genai.owasp.org announcement, 2025-12-09](https://genai.owasp.org/2025-12-09/owasp-top-10-for-agentic-applications-the-benchmark-for-agentic-security-in-the-age-of-autonomous-ai/) (search snippet) and [picussecurity.com blog](https://www.picussecurity.com/resource/blog/owasp-top-10-for-agentic-applications-2026-what-every-security-team-should-know) (vendor summary; wording not checked against OWASP).
- Adjacent agentic categories per secondary summaries: ASI03 identity and privilege abuse (inherited credentials); ASI04 compromised tools or plugins. Same sources as above. **Secondary; verify on genai.owasp.org.**
- Algorand multisig docs: "Each signer must securely manage their keys." Source: dev.algorand.co multisig page (above).
- Observed in this research: one search result contained text addressed to automated agents, asking for actions unrelated to the question. I ignored it. This is a live example of indirect prompt injection reaching a research tool.

### Inferences (proposed design, not yet tested)
- The agent should hold no signing key, no mnemonic, no KMS sign permission, and no multisig membership. Its only power is to create an unsigned proposal (transaction, amount, recipient, reason) in a queue.
- A separate policy service (not the model) should check each proposal against hard limits: per-transaction cap, daily cap, allow-listed recipients, and an asset allow-list. Failing checks reject the proposal. This follows OWASP's complete-mediation advice.
- Signing happens only by humans on separate devices, after decoding the transaction on a screen that is not the one that built it (see failure modes).
- Secrets: no long-lived cloud keys in the agent's environment; agent credentials scoped to "create proposal" only; signing credentials never reach an agent runtime. Use short-lived, narrowly scoped identities for any automation that touches KMS.
- Prompt injection: treat all tool output, web pages, Discord or Git content as untrusted input; the agent's outputs (proposals) must pass the policy service regardless of how persuasive the model's reasoning is.
- Logging: record every proposal, policy decision, approval and signature with its transaction hash. OWASP notes logging limits damage but does not prevent excessive agency, so it is necessary but not sufficient.

### Gaps
- No Algorand-specific or game-specific agent-signing reference was found in this pass.
- Specific OWASP wording was taken from the fetched LLM06 page; the agentic list wording comes from secondary sources and was not checked against genai.owasp.org in full: **partly unverified**.
- No measured incident data on agent-initiated payment errors was found.

---

## Gap for a small team and a minimal, affordable design

### Takeaway
A workable small-team design can be built from a 2-of-3 native multisig (or a Pera Shared Account on top of it), with one member held in KMS and two held by humans on separate devices, plus an off-chain proposal queue, a policy service with spending limits, and an outflow alert and audit log. Published costs are roughly $1 to $2 per month for the KMS key, $0 published for the multisig and approval app, and the build cost is engineering time. No enterprise custodian fits a small budget on published numbers. All hardware and Algorand-specific signing steps still need a TestNet test.

### Cited Findings
- Costs taken from the sections above: KMS $1.00 per key per month (AWS); Pera Shared Accounts no published fee; native multisig on-chain fees only; enterprise custodians from about $999 per month (Fireblocks, aggregator) with no confirmed Algorand support.

### Inferences (minimal design; estimates are mine, labelled)
1. **Signers:** 2-of-3 multisig. Member A: AWS KMS Ed25519 key (about $1.00 per month plus request fees; Ed25519 rate unverified). Members B and C: human-held keys on separate devices (Ledger or a mobile wallet; roughly $160 to $240 for two Nano-range devices at aggregator prices, unverified). Note that Ledger hardware signing of Algorand multisig is unverified, so B and C may need to be mobile-wallet keys until tested.
2. **Approval:** the proposal queue lives in the app database. Any treasury transaction needs a logged proposal, a policy check, and two approvals on separate devices. Pera Shared Accounts can provide the approval UI if its signing flow is confirmed to fit.
3. **Spending limits:** enforced by the policy service before proposals reach signers. Native Algorand multisig has no such limits; this is a build item, not a purchased one.
4. **Outflow alerts:** an indexer or node watcher on the treasury address that notifies on any outflow not matching an approved proposal. Cost depends on the hosting chosen; **not priced here**.
5. **Audit log:** append-only record of proposals, policy decisions, approvals, and on-chain transaction IDs; keep KMS CloudTrail on. Storage cost is small; not priced here.
6. **Rotation and recovery:** a dated runbook for replacing one signer, tested on TestNet before MainNet; keep the quantum note in mind by checking the multisig address with `algokey pq check-address` (source: Algorand multisig page).
7. **Agents:** no signing authority; proposal creation only (see last section).

Estimated recurring cost for this design: about $1 to $2 per month in KMS plus negligible request fees, plus hosting for the queue and watcher (not priced). Estimated one-time hardware cost: about $160 to $240 (aggregator prices, unverified). Engineering build cost: not estimated.

### Gaps
- Whether a KMS Ed25519 key can be a multisig member and sign subsignatures correctly on Algorand: **untested**.
- Ledger or mobile-wallet signing of multisig on Algorand: **unverified**.
- Whether an enterprise custodian covers Algorand treasuries: **unverified**.
- Hosting, monitoring and engineering costs: **not priced**.
- Owner approval required for any MainNet step, per repository rules; nothing here authorises moving funds.
