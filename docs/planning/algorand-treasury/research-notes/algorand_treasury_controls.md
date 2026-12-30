# Algorand Treasury Controls: ASA Roles, Multisig, Rekeying, Network Verification, Approval Workflows

Research date: 2026-12-30. Scope: read-only public documentation and public web sources. No transaction was built, signed or sent. No wallet, mnemonic or key material was opened. No network endpoint was queried. No game-repository file was modified.

Source-quality legend used below:
- **[fetched]** = the page was opened and the quoted text was read on 2026-12-30.
- **[snippet]** = only a search-result summary was seen. Treat as unverified until the page is opened.
- Page dates: the official ASA, multisig, rekeying, ARC-55, ARC-71 and networks pages showed **no publication date** when fetched. Where a date is shown it is given.

Several official developer URLs redirect. developer.algorand.org now redirects to dev.algorand.co, so the dev.algorand.co URLs are the ones cited.

---

## Key Question 1: What can each ASA role (manager, reserve, freeze, clawback) do, and can it be permanently removed?

### Takeaway
Each of the four control addresses is set on the asset and governs one specific transaction type. Only the manager can change the other three addresses. Clearing a role to the empty/zero value is one-way, and a cleared manager freezes all future configuration changes. The reserve role has no protocol power.

### Cited Findings
- Manager "authorizes transactions that reconfigure or destroy an asset," and "If a manager address is specified, it can later update the control addresses shown in this section." [fetched] — https://dev.algorand.co/concepts/assets/overview (date: undated)
- "To update an asset's configuration, the current manager account must sign the transaction. The manager can change the manager, reserve, freeze, and clawback addresses." [fetched] — https://dev.algorand.co/concepts/assets/asset-operations (undated)
- "Created assets can be destroyed only by the asset manager account." and destruction requires "All of the assets must be owned by the creator of the asset before the asset can be deleted." [fetched] — https://dev.algorand.co/concepts/assets/asset-operations (undated)
- Reserve: "The reserve account holds non-circulating units of the asset instead of the creator account." and "The reserve address is an informational designation and is not a protocol-enforced supply control mechanism." [fetched] — https://dev.algorand.co/concepts/assets/overview (undated)
- Reserve change: the new reserve "must first opt in before receiving the remaining supply." [fetched] — https://dev.algorand.co/concepts/assets/overview (undated)
- Freeze: "The freeze account can freeze or unfreeze asset holdings for specific accounts." "Frozen accounts cannot send or receive the asset." [fetched] — https://dev.algorand.co/concepts/assets/overview (undated)
- Freeze transactions "requires a transaction that is signed by the freeze account." [fetched] — https://dev.algorand.co/concepts/assets/asset-operations (undated)
- Clawback: "The clawback account can transfer assets from one account to another, provided both accounts have opted in to the asset." Described as "often used to enforce compliance rules or recover assets when contractual conditions are violated." [fetched] — https://dev.algorand.co/concepts/assets/overview (undated)
- Clawback authorization: the transaction is "Authorized by: Asset Clawback Address." [fetched] — https://dev.algorand.co/concepts/assets/asset-operations (undated)
- Protocol rule for clawback: "If the asset sender field is non-zero, the transaction MUST be issued by the asset's clawback address." Clawback transfers "cannot allocate or close out holdings." "In this clawback case, freezes MUST be bypassed on both the source and destination of this transfer." [fetched] — https://specs.algorand.co/ledger/ledger-txn-semantics-asset (spec, undated)
- Clearing: "Setting any of the four control addresses to an empty string "" permanently removes that capability." "For example, clearing the freeze address permanently disables the ability to freeze asset holdings." [fetched] — https://dev.algorand.co/concepts/assets/overview (undated)
- Clearing caution: "Setting any control address to empty permanently removes that capability from the asset." "Use caution when clearing addresses by setting them to empty strings." [fetched] — https://dev.algorand.co/concepts/assets/asset-operations (undated)
- Protocol rule for zero keys: "Once a key is set to zero, it cannot be updated." and "A zero manager address means no such transaction can be issued." This applies to "the manager, reserve, freeze, and clawback keys." [fetched] — https://specs.algorand.co/ledger/ledger-txn-semantics-asset (spec, undated)
- Destroy in the spec: "If the asset parameters are omitted (the zero value), the asset is destroyed." Allowed "only if the asset creator holds all of the units of that asset." [fetched] — https://specs.algorand.co/ledger/ledger-txn-semantics-asset (spec, undated)
- Opt-in: "Before a new asset can be transferred to a specific account, the receiver must opt-in to receive the asset." [fetched] — https://dev.algorand.co/concepts/assets/overview (undated)
- DefaultFrozen: "If true, asset holdings are frozen by default in every account." Accounts "must be explicitly unfrozen before they can transfer the asset." [fetched] — https://dev.algorand.co/concepts/assets/overview (undated)
- Zero-address versus empty-string: the docs say "empty string" (fetched pages above). The spec says "zero" (fetched above). Search summaries describe the two as interchangeable [snippet]. The fetched pages do not state the equivalence in one sentence. Treat the equivalence as supported but confirm it against a testnet asset before relying on it.
- Non-transferable pattern (ARC-71): "Manager address is able to revoke the NTA ASA by setting the Manager address to `ZeroAddress`." "The Clawback parameter MUST be the `ZeroAddress`." Page shows no date or status. [fetched] — https://dev.algorand.co/arc-standards/arc-0071/
- Royalty caution (ARC-18): "Clawback should NEVER be set to the zero address because that mechanism depends on clawback." [snippet, not fetched] — https://dev.algorand.co/arc-standards/arc-0018/

### Inferences
- Clearing the manager is the strongest irreversible step. It locks the manager, reserve, freeze and clawback values permanently, because those can only be changed by the manager. A cleared manager also blocks asset destruction.
- Clearing clawback is permanent and removes the ability to move any holder's units. This is the main holder-protection lever in the protocol, but it cannot be reversed afterwards.
- Clearing freeze is permanent and removes the ability to freeze accounts. A DefaultFrozen asset that has freeze cleared can never be unfrozen per account, so the design must be settled before this step.
- Because the reserve is informational, reserve-based supply accounting (for example, a treasury reserve) must be enforced by off-chain or application logic. The protocol will not stop the reserve from being moved out by its own holder.
- A clawback transfer bypasses freezes on both sides. A freeze alone is not a complete restriction if clawback is still set.

### Gaps
- Whether the zero address and the empty string produce exactly the same stored state was not confirmed by a fetched page. Verify on TestNet with the exact SDK in use.
- The exact behaviour of an asset-config transaction that clears a role while also changing other fields was not read in full. Only the quoted "Other parameters are immutable" line was seen [fetched] — https://specs.algorand.co/ledger/ledger-txn-semantics-asset.
- No Foundation source was found that states recommended role assignments for a game or public token.

---

## Key Question 2: How does multisig work (threshold, ordering, signing), how does rekeying change control without changing the address, and what happens if a signer is compromised?

### Takeaway
An Algorand multisig is a deterministic address derived from an ordered list of addresses, a threshold and a version. Rekeying changes which key(s) authorize an account while keeping its address. A signer compromise is only partly recoverable: the protocol requires the current authorized signers to authorize the rekey, so rotation after compromise depends on the threshold still being reachable.

### Cited Findings
- Multisig definition: "a logical representation of an ordered set of addresses with a threshold and version." [fetched] — https://dev.algorand.co/concepts/accounts/multisig (undated)
- Threshold: "The threshold determines how many signatures are required to authorize any transaction from this account." [fetched] — https://dev.algorand.co/concepts/accounts/multisig
- Version: "the version specifies the multi-signature protocol being used." [fetched] — https://dev.algorand.co/concepts/accounts/multisig
- Address ordering: "The order of addresses matters when creating the multi-signature account." Signature order does not: "The order of signatures does not matter when signing a transaction." [fetched] — https://dev.algorand.co/concepts/accounts/multisig
- No nesting: "Multi-signature accounts cannot include other multi-signature accounts as participants." [fetched] — https://dev.algorand.co/concepts/accounts/multisig
- Funding: "You must send Algos to the multi-signature address to initialize its state on the ledger." [fetched] — https://dev.algorand.co/concepts/accounts/multisig
- Pera Shared Accounts uses the same rules: native multisig, "Address order matters." Signature order does not. Multisig cannot include another multisig. "A Shared Account needs at least 2 participants and can have up to 16." Page updated December 14, 2026. [fetched] — https://support.perawallet.app/en/article/introduction-to-shared-accounts-1j0dt2g/
- Pera: "Each signer must securely manage their private key." "Critical multisig signers should use keys dedicated exclusively for multisig." [fetched] — https://support.perawallet.app/en/article/introduction-to-shared-accounts-1j0dt2g/
- CLI for creating a multisig with threshold: `goal account multisig new ... -T 2` [snippet] — https://developer.algorand.org/docs/clis/goal/account/multisig/new
- Extra signatures beyond the threshold are allowed but unnecessary [snippet, not fetched] — https://developer.algorand.org/docs/features/transactions/signatures
- Rekey definition: rekeying "enables an Algorand account holder to maintain a static public address" while changing the authorizing key(s). [fetched] — https://dev.algorand.co/concepts/accounts/rekeying (undated)
- auth-addr: "defines the required authorized address." The protocol "never stores `auth-addr` equal to the account's own address." [fetched] — https://dev.algorand.co/concepts/accounts/rekeying
- Rekey steps: "Construct a transaction that specifies an address for the rekey-to parameter." "Add the required signature(s) from the current authorized address." "Send and confirm the transaction on the network." [fetched] — https://dev.algorand.co/concepts/accounts/rekeying
- Allowed rekey targets: "single key address, multisignature address, logic signature program address, or post-quantum address." [fetched] — https://dev.algorand.co/concepts/accounts/rekeying
- Warning on the protocol's lack of checks: "The protocol does not validate control of the required spending key(s)" when a rekey-to is sent. "It is incumbent upon the user to ensure proper key management practices." [fetched] — https://dev.algorand.co/concepts/accounts/rekeying
- Revert: "Using the `--close-to` parameter on any transaction from a rekeyed account will remove the `auth-addr` field." "should be used with caution by keyholder(s) of `auth-addr`." [fetched] — https://dev.algorand.co/concepts/accounts/rekeying
- Closing a rekeyed account to zero balance loses the rekey setting: "If an account is closed (balance to 0), the rekey setting is lost." [fetched] — https://dev.algorand.co/concepts/accounts/rekeying
- Rekeying a multisig member does not change the multisig: "Rekeying members of a multisignature does not affect the multisignature authorization since it's composed of Addresses, not accounts. If necessary, the multisignature account would need to be rekeyed." [fetched] — https://dev.algorand.co/concepts/accounts/rekeying
- Foundation wallet guide (dated Feb 1, 2024, updated Nov 19, 2026): rekeying allows "users to change their Private Spending key without the need to change their Public Address," with a hardware wallet, a multisig account, or a smart-contract key as options. [fetched] — https://algorand.co/learn/wallet-security-best-practices
- Community caveat: rekeying a single signer does not protect a multisig still using the compromised key. [snippet, forum, not official] — https://forum.algorand.co/t/how-to-rekey-wallet-accounts-from-mainnet-node-goal-cmds/9079
- A Foundation blog (May 2026) describes rekeying a solo account to a multisig or rotating after compromise [snippet only; URL not captured reliably]. Unverified.

### Inferences
- Multisig threshold is the only protocol-level spending policy. There are no spend limits, time locks or per-transaction approval rules in the multisig itself. Those would come from wallet or application logic, or from an approval contract (see Question 5).
- Compromise of fewer than the threshold number of keys cannot move funds directly, but it can help an attacker reach the threshold. Compromise of the threshold number of keys gives full control.
- Rotating a compromised multisig requires a rekey transaction authorized by the current signers at threshold. If the threshold is no longer reachable with honest keys, the account cannot be rotated through the protocol. This is an inference from the rekey rule that "the existing authorized address must provide authorization."
- Because rekey targets are not validated, a mistyped rekey-to address can lock an account. Rekey-to should be tested on TestNet with the exact target.
- Rekeying a single key to a multisig is a valid migration path that keeps the address. The treasury address can therefore be the same address as the one players see, while its controller changes.

### Gaps
- No fetched Algorand page gave the rule for signatures beyond the threshold. The snippet claim is unverified.
- No official Foundation runbook for signer compromise was found.
- The Foundation May 2026 rotation post was not opened. Its content is unverified here.

---

## Key Question 3: The standard way to verify a TestNet deployment before MainNet, and what to check on-chain

### Takeaway
Confirm the network by genesis hash and node version, not by genesis ID. Then verify each ASA control address, each opt-in, each balance and the transaction history. The official networks page gives the genesis IDs and hashes used below, but it lists no public endpoints.

### Cited Findings
- Genesis IDs and hashes (fetched 2026-12-30, page version v5.0.0-stable for MainNet and TestNet, v5.0.0-beta for BetaNet; no date shown):
  - MainNet: genesis ID `mainnet-v1.0`, genesis hash `wGHE2Pwdvd7S12BL5FaOP20EGYesN73ktiC1qzkkit8=` — https://dev.algorand.co/concepts/protocol/networks
  - TestNet: genesis ID `testnet-v1.0`, genesis hash `SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=` — https://dev.algorand.co/concepts/protocol/networks
  - BetaNet: genesis ID `betanet-v1.0`, genesis hash `mFgazF+2uRS1tMiL9dsj01hJGySEmPN28B/TjjvpVW0=` — https://dev.algorand.co/concepts/protocol/networks
- The search-result snippets carried the same two hashes [snippet] — https://developer.algorand.org/docs/reference/algorand-networks (redirects to the page above).
- Page guidance: "Validate that your transactions match the network you plan to submit them to." The version "Should match goal -v or GET /versions build version." The genesis ID "should not be used as a unique identifier." [fetched] — https://dev.algorand.co/concepts/protocol/networks
- Genesis files: "These directories each contain the `genesis.json` file for that instance of the public Algorand networks." [fetched] — https://dev.algorand.co/nodes/management/switch-networks (undated)
- Public endpoints: the official networks page lists none. It links only TestNet and BetaNet faucets [fetched] — https://dev.algorand.co/concepts/protocol/networks.
- Third-party endpoints seen only in search results and not verified: Nodely MainNet algod `https://mainnet-api.4160.nodely.dev` and indexer `https://mainnet-idx.4160.nodely.dev`; Nodely TestNet indexer `https://testnet-idx.4160.nodely.dev`; a legacy TestNet algod `https://testnet-api.algonode.cloud` [snippet] — https://nodely.io/docs/free/endpoints/. Tatum gateways also exist [snippet] — https://algorand-testnet.gateway.tatum.io/llms.txt. Neither was used or tested in this research.
- Asset lookup: `goal asset info` reports manager, reserve, freeze and clawback addresses, default-frozen status and issued amounts [snippet] — https://developer.algorand.org/docs/asa. The Indexer asset lookup returns the same role fields. "An empty value means clawback isn't allowed" [snippet] — https://dev.algorand.co/reference/rest-api/indexer/operations/lookupassetbyid/
- Opt-in and freeze state are readable per account (the spec defines freeze flag updates per account) [fetched] — https://specs.algorand.co/ledger/ledger-txn-semantics-asset

### Inferences (suggested checklist, not a documented standard)
1. Node check: run `goal node status` or the version endpoint on the node used. Confirm the genesis hash matches the value above for the intended network, and confirm the version matches the published network version. Do not rely on the genesis ID alone.
2. Asset check: read the asset ID, creator, total, decimals, default-frozen flag, and the manager, reserve, freeze and clawback addresses. Record the expected value for each role and whether each is set or cleared.
3. Opt-in check: list the accounts that hold or have opted in to the asset. Confirm that every player-facing account and the treasury account have opted in and that no unexpected account has frozen status.
4. Balance check: confirm the treasury balance and the reserve balance match the intended supply split.
5. History check: page the transaction history for config, freeze and clawback transaction types. Any clawback or freeze transaction on a player account is a red flag to investigate.
6. Multisig and rekey check: confirm each treasury multisig's ordered address list, threshold and version. Confirm the `auth-addr` of every treasury account.
7. Repeat the same checks on MainNet against the MainNet genesis hash before any value moves.

These steps are an inference from the documented fields and the genesis guidance. No official Algorand checklist was found.

### Gaps
- No official TestNet algod endpoint was confirmed. Verify one before hardcoding it.
- The exact `goal` and REST calls for reading the genesis hash from a running node were not fetched. The tutorial snippet shows a genesis hash in node status output [snippet].
- Nothing was run against any network in this research.

---

## Key Question 4: Official docs, custody and key-handling guidance, and what auditors or the Foundation publish

### Takeaway
Algorand's official wallet guidance on key handling is short and generic. The developer guidelines say key management is application-specific and must be tailored. No Foundation audit of multisig or rekeying was found. Incident evidence in the public record concerns wallet key theft, not ASA clawback or treasury abuse.

### Cited Findings
- Wallet guidance (fetched, dated Feb 1, 2024; updated Nov 19, 2026): "Use a secure hardware wallet such as Ledger..."; "Protect your seed/recovery phrase offline and make more than one copy."; "Split the phrase in half and store it in two separate locations"; "If you lose your 25-word recovery passphrase that unlocks the account, no one can grant you access." Multisig is not given a best-practice section. — https://algorand.co/learn/wallet-security-best-practices
- Guidance on splitting a seed is given without the tradeoff. Each half is partial and a lost half may make the account unrecoverable. This tradeoff is an inference, not stated on the page.
- Developer guidelines: key management is described as needing expert tailoring to each application [snippet] — https://developer.algorand.org/docs/get-details/dapps/smart-contracts/guidelines. Not fetched.
- Rekeying docs place the burden on the account holder: "It is incumbent upon the user to ensure proper key management practices." [fetched] — https://dev.algorand.co/concepts/accounts/rekeying
- Pera: each multisig signer must manage its own key, and multisig signers should use dedicated keys [fetched] — https://support.perawallet.app/en/article/introduction-to-shared-accounts-1j0dt2g/
- Audit scanner: Trail of Bits lists a checklist item to "validate RekeyTo in all transaction types" [snippet, third-party tool, not Foundation guidance] — https://trailofbits.com/skills/algorand-vulnerability-scanner/
- Multisig checklist: Cantina publishes a generic multisig security checklist, not Algorand-specific [snippet] — https://cantina.xyz/resources/multisig-security-checklist
- Search found no Algorand Foundation audit of multisig or rekey mechanics and no standalone key-management standard.

### Incidents (relevant to keys and treasuries)
- MyAlgo wallet drain, February 2023: cointelegraph dated the article Feb 28, 2023. Estimated losses were about $9.2 million. The Algorand Foundation CTO said about 25 accounts were affected and that the exploit was "not the result of an underlying issue with the Algorand protocol." MyAlgo said mnemonic wallets with keys stored in a browser were especially vulnerable and advised users to withdraw. The D13 report, which is not from MyAlgo or the Foundation, said the most probable scenarios included "targeted exfiltration of unencrypted private keys." — https://cointelegraph.com/news/myalgo-users-urged-to-withdraw-as-cause-of-9-2m-hack-remains-unknown (fetched). Loss estimates varied across outlets (search snippets gave $8.6M to $9.6M) [snippet].
- Foundation CEO X account hijack, January 2024: attacker posted a scam message. Foundation told holders not to click links [snippet] — https://cryptonews.com/news/community-notice-algorand-foundation-ceos-x-account-hacked.htm
- HermesVault breach: about 261,000 ALGO stolen and the protocol shut down [snippet, not verified] — https://cryptorank.io/news/feed/a03cd-hermesvault-shuts-down-algo-hack
- No public incident of ASA clawback abuse against holders was found in the searches. This is a negative search result, not proof that none occurred.
- Similar chains: no incident search was completed for other chains. This is a gap.

### Inferences
- The publicly recorded Algorand losses are key-custody failures (browser-stored mnemonics, phishing or targeted exfiltration). A treasury design should assume the same threat: keys must not sit in browsers, mobile apps or CI secrets.
- Because no Foundation key-management standard was found, the game's own key policy must be written and reviewed internally, citing the protocol primitives above.

### Gaps
- No fetched Algorand Foundation document sets a treasury or custody standard.
- The AlgoKit secret-management page was fetched but truncated before its guidance on mnemonics and environment variables. That guidance is unverified here.
- Auditor guidance specific to ASA control-role configuration was not found.

---

## Key Question 5: Approval-workflow standards (ARC-55, Pera Shared Accounts) and what they enforce

### Takeaway
Pera Shared Accounts is native multisig with a threshold and no on-chain policy engine beyond that. ARC-55 is a contract that stores pending transactions and signatures so signers can coordinate on-chain. It does not verify signatures or the threshold at storage time, and it leaves transaction review to signers. Neither one limits what an approved transaction can do.

### Cited Findings
- ARC-55 purpose: a contract that "stores multisig metadata, pending transactions, and signatures on Algorand, so signers can coordinate on-chain instead of exchanging transactions off-chain." [fetched] — https://dev.algorand.co/arc-standards/arc-0055 (undated; status not shown in the fetched content)
- ARC-55 methods: `arc55_setup(uint8, address[])` sets threshold and signers; `arc55_newTransactionGroup`; `arc55_addTransaction`; `arc55_setSignatures`; `arc55_clearSignatures`; `arc55_getSignatures`; read-only lookups; storage-cost helpers. [fetched] — https://dev.algorand.co/arc-standards/arc-0055
- ARC-55 setup restriction: setup can be repeated "only before any transaction group nonce exists. After that, the metadata is immutable." [fetched] — https://dev.algorand.co/arc-standards/arc-0055
- ARC-55 threshold: "The spec does not say the contract verifies signatures or checks the threshold at storage time. Meeting the threshold is described as part of constructing the multisig transaction." [fetched] — https://dev.algorand.co/arc-standards/arc-0055
- ARC-55 final broadcast: "Anyone can build a multisignature transaction from the collected signatures and submit it to the network. The contract itself does not submit it." [fetched] — https://dev.algorand.co/arc-standards/arc-0055
- ARC-55 security notes: "End users are expected to review each transaction before generating a signature for it." "the worst-case scenario would involve incorrect transactions and invalid signatures being stored on-chain." The contract "does not have the capability to create or use multisignature accounts." [fetched] — https://dev.algorand.co/arc-standards/arc-0055
- ARC-55 internal inconsistency: the `arc55_clearSignatures` entry lists SignatureSet among its events, while the top-level events list names SignatureCleared [fetched] — https://dev.algorand.co/arc-standards/arc-0055
- ARC-55 status: March 2024 Algorand Wallet Council note said the ARC was "ready to be implemented" with clarifications pending [snippet] — https://github.com/algorandfoundation/technical-adoption-committee/wiki/Algorand-Wallet-Council-2024-03-15. No current status was confirmed. Check the ARC repository before citing a status.
- Pera Shared Accounts: native multisig; threshold set at creation; "Transactions remain pending until the required threshold is met." Signing can be synchronous or asynchronous ("Signer can close Pera while awaiting signatures"). Pending items are tracked in an Inbox. The article does not state whether pending state is on-chain or in the app. [fetched] — https://support.perawallet.app/en/article/introduction-to-shared-accounts-1j0dt2g/
- Pera does not allow watch accounts, Quantum Accounts or Shared Accounts as participants. Shared access requires one participant account in the signer's own wallet. [fetched] — same URL.

### Inferences
- Neither standard enforces spend policy. A threshold of signatures is the only check. Signers must review each transaction themselves, as ARC-55's own security note says.
- ARC-55 adds an auditable on-chain record of who signed what and when, which is useful for treasury review. The record is only as good as the signers' review.
- Pera Shared Accounts is the simpler operational option. ARC-55 adds on-chain coordination and storage costs (each contract interaction carries a fee and minimum-balance cost, per the spec's cost helpers).
- A policy layer (amount limits, allowlisted recipients, time locks) is not in either standard. It would need to be built, audited and tested as its own unit.

### Gaps
- Whether Pera's pending-approval state is on-chain was not confirmed.
- ARC-55 current status (Draft, Review or Final) was not confirmed.
- No standard for spend-limit or recipient-allowlist policy was found.

---

## Cross-cutting: clawback risk for a token that players hold

### Takeaway
A clawback address can move units out of any holder's account without that holder's signature, as long as both accounts are opted in. The protocol provides no holder consent step. Clearing clawback is permanent. Public material on this risk is mostly secondary.

### Cited Findings
- Clawback "can transfer assets from one account to another, provided both accounts have opted in." [fetched] — https://dev.algorand.co/concepts/assets/overview
- The protocol lets a clawback transfer bypass freezes on both sides. [fetched] — https://specs.algorand.co/ledger/ledger-txn-semantics-asset
- Clearing clawback is permanent. [fetched] — https://dev.algorand.co/concepts/assets/overview
- Manager can reassign freeze and clawback roles, which makes the manager the most powerful role. [snippet, vendor blog] — https://store.aicerts.ai/blog/understanding-asa-parameters-manager-freeze-clawback-roles
- Centralization of privileged keys is a documented risk category in an academic study of smart-contract centralization, which includes Algorand TEAL patterns. [snippet, secondary] — https://arxiv.org/html/2312.06510v1
- An Algorand forum answer states that if clawback is not cleared, the creator can reclaim tokens from any holder at any time. [snippet, forum] — https://forum.algorand.co/t/token-retiring-post-transaction/3605
- A forum reply describes a "sink" account that holders opt into once and then cannot send from, so holders can burn their own units. [snippet, forum, unverified design] — https://forum.algorand.co/t/token-retiring-post-transaction/3605

### Inferences
- Keeping clawback set means players hold an asset whose units can be taken by the clawback key holder. Players cannot detect this from their own balance except by reading the clawback address and history.
- Clearing clawback before players buy is the only protocol-level way to remove that risk. It cannot be undone. If the game later needs recovery or compliance action, it cannot be restored.
- A middle option, a clawback address controlled by a multisig or approval contract with a published policy, keeps a recovery path with a visible key structure. That is a design choice, not a documented Algorand pattern.

### Gaps
- No documented case of ASA clawback abuse was found.
- No holder-consent or notice standard for clawback on Algorand was found.

---

## Summary of verified versus unverified claims

Verified by fetching primary or official pages on 2026-12-30:
- ASA role definitions, clearing rules, reserve informational status, freeze and clawback authorization (dev.algorand.co asset pages; specs.algorand.co asset semantics).
- Multisig definition, threshold, ordering, nesting limit and funding (dev.algorand.co multisig page).
- Rekeying mechanics, protocol non-validation of rekey targets, close-to reversion (dev.algorand.co rekeying page).
- Genesis IDs and hashes for MainNet, TestNet, BetaNet (dev.algorand.co networks page).
- ARC-55 methods and security notes (dev.algorand.co ARC-55 page; status not shown).
- ARC-71 zero-address revoke pattern (dev.algorand.co ARC-71 page; no status shown).
- Pera Shared Accounts rules (Pera support article, updated Dec 14, 2026).
- MyAlgo incident details (cointelegraph, Feb 28, 2023).

Unverified (snippet or unfetched): third-party endpoints, Trail of Bits and Cantina checklists, Foundation May 2026 rotation post, ARC-18 caution, ARC-55 status, Wallet Council note, forum claims, HermesVault, extra-signature rule, zero-address equivalence.

## Suggested next research (not done here)
1. Open the official TestNet and MainNet node and REST docs to confirm an endpoint and the exact genesis-hash call.
2. Open the Foundation May 2026 rekey post and the Algorand Foundation security pages.
3. Confirm the ARC-55 status in the ARC repository.
4. Test on TestNet only, after approval: clear-to-zero on a throwaway asset, and rekey with a throwaway account. Do not do this on any game asset without owner approval.
