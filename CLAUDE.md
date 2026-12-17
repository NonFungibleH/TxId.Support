# TxID — CLAUDE.md

> **Naming:** the product is **TxID**, not "TxID Support". Renamed across the whole
> codebase (108 replacements, 57 files). The domain stays txid.support and the
> contact stays team@txid.support. /terms and /privacy name TxID as the Service.
>
> **Legal entity:** TxID is a product, not a company. **3UILD** (a US company, sole
> owner) is the contracting party and data controller, defined ONCE in
> `apps/web/lib/legal.ts` and used by /terms and /privacy. A dedicated entity is
> planned; when it exists, that file is the only edit. No governing-law clause yet
> (needs the state of incorporation).

## What this project is

TxID is a B2B embeddable **AI support agent** for DeFi protocols. Protocol teams install a JS snippet on their site; their users get an assistant that knows the protocol's docs, smart contracts, and live on-chain state for a connected wallet, and that records the conditions behind every answer.

> **Naming, user-facing:** never call the product an "AI chatbot" or "support widget". It is an **AI support agent**, or "the assistant". The buyer is an institution, and "chatbot" describes the thing we beat. "Chatbot" stays ONLY in blog copy where it names a competitor.

**Products:**
- `apps/web` — public marketing site (txid.support)
- `apps/app` — B2B dashboard where protocol teams configure their project (app.txid.support)
- `apps/docs` — documentation site, NOT DEPLOYED (see Docs section)
- `packages/react` — published npm package (`@txid/react`) for React embed
- `packages/widget` — embeddable vanilla JS widget (package still a stub, BUT a working script-tag loader ships at `apps/app/public/widget.js`, served as `https://app.txid.support/widget.js` — that's the embed path the docs reference)

---

## Monorepo layout

```
txid-support/
├── apps/
│   ├── web/          Next.js 14, port 3000 — marketing site
│   ├── app/          Next.js 14, port 3001 — B2B dashboard
│   └── docs/         Next.js 14, port 3002 — docs site
├── packages/
│   ├── shared/       @txid/shared — the few things every chain package needs
│   ├── ai/           @txid/ai — Claude RAG pipeline, prompt building, streaming
│   ├── blockchain/   @txid/blockchain — Moralis, block explorers, tx decoder
│   ├── solana/       @txid/solana — Helius RPC, enhanced txs, IDL registry
│   ├── ui/           @txid/ui — shared shadcn/Radix components
│   ├── widget/       @txid/widget — embeddable JS (Phase 3 stub)
│   └── react/        @txid/react — published React component
├── supabase/
│   ├── migrations/   SQL migration files (apply in filename order)
│   └── config.toml
├── turbo.json
└── pnpm-workspace.yaml
```

---

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 14 App Router |
| Auth | Clerk v5 |
| Database | Supabase (Postgres + pgvector) |
| Styling | Tailwind CSS v3 + shadcn/ui |
| AI | Anthropic Claude (claude-haiku-4-5-20251001) |
| Fallback LLM | Groq (llama-3.3-70b-versatile) |
| Embeddings | Voyage AI (voyage-3, 1024 dims) or Cohere |
| Blockchain (EVM) | Moralis API + block explorer APIs (Etherscan etc.) |
| Blockchain (Solana) | Helius RPC + enhanced transaction API |
| Monorepo | Turborepo + pnpm workspaces |
| Deployment | Vercel |

---

## Running locally

```bash
pnpm install
cp .env.example apps/app/.env.local   # fill in keys
supabase start
supabase db reset                      # applies all migrations + seed
supabase gen types typescript --local > apps/app/lib/supabase/types.ts
pnpm dev                               # starts all three apps in parallel
```

Ports: web=3000, app=3001, docs=3002, widget=3003

---

## Environment variables

### AI / Embeddings
- `ANTHROPIC_API_KEY` — Claude API
- `GROQ_API_KEY` — Groq fallback LLM
- `VOYAGE_API_KEY` — Voyage AI embeddings
- `COHERE_API_KEY` — Cohere embeddings (alternative to Voyage)

### Supabase
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

### Auth (Clerk)
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`

### Blockchain (EVM)
- `MORALIS_API_KEY`
- `RPC_URLS` — optional per-chain RPC overrides, JSON keyed by chain name or hex id (see .env.example); unset chains use free public defaults
- `ETHERSCAN_API_KEY` — Etherscan V2 unified key, covers ALL EVM chains (Base, BSC, etc.); the old per-chain BASESCAN/BSCSCAN keys are no longer used

### Blockchain (Solana)
- `HELIUS_API_KEY` — Helius RPC + enhanced transaction API (https://dev.helius.xyz)

### Billing (Stripe)
- `STRIPE_SECRET_KEY` — Stripe API key (enables live checkout + portal)
- `STRIPE_PRICE_PRO` — price ID of the recurring Pro product
- `STRIPE_WEBHOOK_SECRET` — signing secret for `/api/stripe/webhook`

### Rate limiting (optional)
- `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` — distributed limiter for `/api/chat`; falls back to per-instance in-memory when unset

### Platform
- `CRON_SECRET` — bearer token for `/api/cron/*`. REQUIRED: the `x-vercel-cron`-header bypass was removed 2026-08-11 (a pentest found it was spoofable, since Vercel does not reliably strip inbound `x-vercel-*` headers, letting anyone trigger docs re-crawl/re-embed). Every cron call, GitHub Actions or Vercel Cron, must send `Authorization: Bearer $CRON_SECRET`
- `INTEGRATION_ENCRYPTION_KEY` — base64 32-byte AES-256-GCM key (`openssl rand -base64 32`) encrypting integration credentials in `projects.config`. Absent, values pass through in plaintext; rotating it makes stored secrets unreadable, so treat a rotation as a re-save of every integration
- `RESEND_API_KEY` — email notifications (optional)
- `WEBHOOK_SECRET` — HMAC for outbound webhooks
- `PREVIEW_HMAC_SECRET` — dashboard preview token signing
- `NEXT_PUBLIC_DEMO_WIDGET_KEY` — demo project key, baked into the apps/web client (/demo + /check)
- `DEMO_WIDGET_KEY` — same value, server-side on apps/app (demo-key recognition in chat + widget-config routes). NOTE: apps/web and apps/app are SEPARATE Vercel projects with separate env scopes; the robust demo exemption is the `publicDemo` config flag, not these vars
- `NEXT_PUBLIC_PLATFORM_WIDGET_KEY` — platform's own widget embed
- `ADMIN_EMAILS` — comma-separated emails with /admin access
- `TURNSTILE_SECRET_KEY` — Cloudflare Turnstile verification on /api/chat (apps/app)
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY` — invisible Turnstile widget on /check (apps/web)
- `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_WEB_URL` / `NEXT_PUBLIC_WIDGET_URL` — cross-app URLs

---

## packages/ai

Source: `packages/ai/src/`

### Key exports

```ts
// prompt.ts
buildSystemPrompt(params: StreamChatParams): string
// Builds the full Claude system prompt from project config + wallet context.
// Branches: mode="support" (full RAG + tools) vs mode="token" (lightweight FAQ mode).

// stream.ts
streamChatWithTools(systemPrompt, messages, walletConfig, watchedContracts, maxTokens)
// Agentic streaming loop. Claude path: tool use loop with up to 5 rounds.
// Groq path: keyword-detected tool use, same tool interface.

// tools.ts
buildWalletTools(watchedContracts): Tool[]
// Returns ~24 Anthropic tool definitions. Wallet: get_wallet_balance,
// get_recent_transactions, get_transaction_by_hash, get_wallet_approvals,
// diagnose_wallet. Contract: get_contract_info (verification/proxy),
// get_contract_state/data/functions/events/holdings/deployment/transactions,
// get_upgrade_history. Token: get_token_info/allowance/price,
// check_token_safety, get_native_price. Trust: check_address_sanctions
// (OFAC via Chainalysis on-chain oracle, packages/blockchain/src/sanctions.ts).
// Utility: resolve_ens_name, estimate_action, get_network_status,
// create_support_ticket.
executeTool(name, input, walletConfig, watchedContracts): Promise<unknown>
// Executes a tool call. Passes knownAbis map to getTransactionByHash
// so stored ABIs reach the decoder without an extra explorer fetch.

// types.ts
WatchedContractSnapshot   // runtime view passed into tools/stream
ErrorGlossaryEntry        // { error, explanation } for custom revert mapping
```

### System prompt structure (support mode)
1. Role intro
2. Protocol token details
3. Smart contracts list (with error glossary per contract)
4. User wallet section — connected or not, tool use rules, `decodedRevert` interpretation guide
5. Protocol documentation (RAG excerpts)
6. Escalation rules
7. Universal communication rules
8. Persona style block

### decodedRevert interpretation in prompts
The prompt instructs Claude to interpret each `cause`:
- `out_of_gas` → gas LIMIT (not ETH balance), tell user to increase in advanced wallet settings
- `revert_reason` → translate raw string to plain English
- `custom_error` → check error glossary first, then DeFi knowledge
- `panic` → programming error, explain in context
- `unknown_revert` → if `rawHex` present: mention ABI upload; if absent: common causes list

---

## packages/blockchain

Source: `packages/blockchain/src/`

### Key exports

```ts
// wallet.ts
getTransactionByHash(hash, chainId, knownAbis): Promise<Transaction>
// Fetches tx via Moralis. For failed txs, calls decodeTxRevert.
// knownAbis: Record<address, abiJsonString> — skips explorer fetch if present.
getRecentTransactions(address, chainId, contractAddress?): Promise<Transaction[]>
// Out-of-gas detected locally (gasUsed ≥ 99% of gasLimit) for recent txs.

// decoder.ts
decodeTxRevert(params): Promise<DecodedRevert>
// Replay chain: out-of-gas → eth_call replay → Error(string) → Panic(uint256)
// → 4byte.directory + explorer ABI in parallel → unknown_revert
fetchAbiFromExplorer(address, chainId): Promise<string | null>
// Checks Etherscan/Basescan/BscScan for verified contract ABI.
// Returns null if unverified or API key missing.

// types.ts
DecodedRevert {
  cause: "out_of_gas" | "revert_reason" | "custom_error" | "panic" | "unknown_revert"
  reason: string          // plain English (set by decoder)
  errorName?: string      // Solidity error name if decoded
  errorSignature?: string
  rawHex?: string         // raw revert data if cause is unknown_revert
  gasInfo: { used, limit, percentUsed }
}
// Transaction has decodedRevert?: DecodedRevert added
```

### Chain support
Chains are configured in `CHAIN_CONFIGS` in `types.ts`. Block explorer API keys map by chain ID. Out-of-gas detection is done purely in arithmetic (no RPC call) for the recent-tx list; full decode is only triggered on `get_transaction_by_hash`.

**Honesty of reads (2026-09-03):** `getTransactionByHash` throws
`LookupUnavailableError` when nobody answered (see Engineering rules); the
decoder returns `state_dependent` for a replay that succeeds and replays at
`blockNumber - 1`; `nativeSymbol(chainId)` replaces every `?? "ETH"`;
`sanitizeChainText` guards token text and revert strings; `DEFAULT_CHAINS` is
derived from `CHAIN_CONFIGS`. Tests: `lookup-unavailable`, `state-dependent`,
`indexer-down`, `absence-is-not-a-finding`, `chain-id-spelling`, `text`.

**Non-Moralis chains (e.g. Etherlink, `0xa729`/XTZ):** Moralis doesn't index every chain. A `ChainConfig` with NO `moralisChain` but a `blockscoutApi` base routes the wallet tools (balances, recent txs, single-tx) through `blockscout-wallet.ts` instead — Blockscout v2 REST for lists/token-balances, RPC (`eth_getTransactionByHash`/receipt/`eth_getBlockByNumber`) for single txs + the revert decoder. `usesBlockscoutWallet(chainId)` gates the dispatch inside `wallet.ts`. Approvals degrade to `[]` (no clean Blockscout endpoint). Explorer/ABI still works via `explorerQuery` (add the chain to `BLOCKSCOUT_BASES` in `blockscout.ts`). Adding such a chain touches: `CHAIN_CONFIGS`, `BLOCKSCOUT_BASES`, `SUPPORTED_CHAINS` (apps/app config), the CHAIN_NAMES maps (prompt.ts + ConversationList.tsx), and `apps/web/lib/chains.ts` (+ a `/public/chains/<Name>.png` logo, else ChainLogo shows a monogram). `DEFAULT_CHAINS` in `packages/blockchain/src/diagnose.ts` is derived from `CHAIN_CONFIGS` since 2026-09-03; it was a hand-written list that omitted Etherlink, so the API's auto-detect never searched it.

> **THAT CHECKLIST IS NOW ENFORCED** by `apps/app/lib/__tests__/chain-registry.test.ts`,
> and it found a live gap the moment it was written: **Robinhood Chain
> (`0x1237`) was in neither CHAIN_NAMES map**, so a Robinhood user's
> conversation showed "Chain 0x1237" in the dashboard and the model was handed
> the raw hex rather than the chain's name. The chain had been live on the
> marketing site for over a week. Missing a step in this checklist is SILENT:
> nothing errors, nothing logs, and the only symptom is an assistant that
> sounds like a database.
>
> The test checks only the CANONICAL hex ids. `CHAIN_CONFIGS` carries both
> `"0x1"` and `"1"` for every chain, which is the #69 fix (a decimal id
> silently resolved to Ethereum), and requiring decimal entries everywhere
> would demand rows nothing reads. Testnets are excluded from the
> public-page check: they are offered for development and have nothing to sell.

---

## packages/solana

Source: `packages/solana/src/`

Chain ID string: `"solana"` (not a hex value). **UNPAUSED 2026-09-08**, and
`PAUSED_CHAINS` is now empty.

**It was paused on a credential, and the note saying so was wrong about why.**
It read "until `HELIUS_API_KEY` is set in Vercel: without it every Solana read
fails". True of our code, false of Solana: `getBalance` and
`getTokenAccountsByOwner` are standard JSON-RPC methods Helius merely proxies,
and history is `getSignaturesForAddress` plus `getTransaction`. `rpc.ts`
answers all of them keyless, so the chain no longer waits on anything of
Howard's. Same shape as the HyperEVM entry below: a note describing a blocker
outlived the thing that made it one.

### `rpc.ts`: Solana with no key
`dispatch.ts` picks the path in ONE place and PREFERS Helius wherever the key
exists (enriched output, one call per page rather than one per transaction).
It is deliberately NOT a fall-through on error: a Helius outage must surface as
`unavailable`, not be quietly re-served from a source with different fields.

**What the keyless path gives up:** `description` and `type` are Helius's own
interpretation and no node produces them, so they are **null**. Assembling a
description from the instruction list would invent the field a user is most
likely to quote back.

**What it gains:** raw `getTransaction` carries `meta.logMessages`, and an
Anchor program prints its own error name and number there. That is the
AUTHORITATIVE branch of `decodeSolanaError`'s ladder and the enriched path
carries no logs at all, so a failure read this way decodes at least as well.

> **AN EMPTY HISTORY IS NOT AN ANSWER UNLESS THE NODE IS ARCHIVAL, and this was
> measured, not reasoned.** `solana-rpc.publicnode.com` returns an EMPTY LIST,
> HTTP 200, no error, for a wallet whose last activity was 25 days ago, because
> it keeps about three days of ledger (`getFirstAvailableBlock` 444,703,101
> against a current slot of 445,356,904). `api.mainnet-beta.solana.com` returns
> that wallet's five real signatures. On a pruning node "this wallet has no
> transactions" and "my ledger does not go back that far" are the same
> response. So `isArchival()` gates every empty result, fails CLOSED when
> retention cannot be established, and caches the FACT rather than the block
> number, which goes stale immediately. This is rule 1 arriving from upstream,
> where no care in our own code would have caught it, and the user it reaches
> is the one who came back after a month to ask where their money went.

**Set `SOLANA_RPC_URLS` to a keyed archival provider before real traffic.** The
keyless default is `api.mainnet-beta.solana.com`, which rate-limits hard and is
not meant for production load. The failure mode under a rate limit is an honest
`unavailable`, never a wrong answer, which is what makes shipping on it
acceptable rather than good.

**`packages/solana` had no `test` script**, so `turbo run test` skipped the
package and `errors.test.ts` and `lookup.test.ts` had never once run in CI.
They passed when finally run, which is the point: the failure is silent by
construction and looks exactly like a green board.
`apps/app/lib/__tests__/test-scripts-registered.test.ts` now fails if any
workspace holds test files without a `test` script. Solana was the only one.

### Key exports

```ts
// helius.ts
getSolanaWalletBalance(address): Promise<SolanaBalance>
// getBalance (lamports → SOL) + getTokenAccountsByOwner (max 30 tokens, skips zero-balance)

getSolanaRecentTransactions(address, programAddress?, limit): Promise<SolanaTransaction[]>
// GET https://api.helius.xyz/v0/addresses/{address}/transactions — enriched format

getSolanaTransactionBySignature(signature): Promise<SolanaTransaction | null>
// POST https://api.helius.xyz/v0/transactions — single enriched tx

// errors.ts
decodeSolanaError(err, ctx): DecodedSolanaError
// Turns {"InstructionError":[3,{"Custom":6001}]} into an explanation. Built from
// 164 real mainnet failures (2026-09-07): 90% Custom, 8% ProgramFailedToComplete,
// 2% ComputationalBudgetExceeded. 9.5% of ALL transactions in a sampled slot had
// failed, ~20x the Aptos rate.
//   THE `err` OBJECT DOES NOT NAME THE PROGRAM. It gives an instruction index.
//   Two sources fill that in: `logs` ("Program <id> failed:") on the raw RPC
//   path, and `programIds` (instruction list) on the Helius enriched path.
//   Verified: program identified on 56 of 56 live failures.
//   LADDER: Anchor's own error log ("Error Code: X. Error Number: N. Error
//   Message: M.", present on ~11% and authoritative when it is) -> System
//   Custom(1) -> Anchor's reserved RANGES (100/1000/2000/3000, which name the
//   KIND of failure and are far more stable than individual codes) -> honest
//   floor. 6000+ is a program's OWN error space, so an unmapped one says the
//   meaning is defined by the program, and never invents it. 88% of live
//   failures currently take the honest floor; per-program error maps are what
//   close that, exactly as PROTOCOL_ERRMAPS does on Aptos.

// errmap.ts — GENERATED by scripts/build-errmap.ts from scripts/harvested-errors.json.
// PROGRAM_ERRMAPS: 54 definitions across 39 programs, HARVESTED from live mainnet
// rather than written. Anchor prints its own name/number/message when it fails,
// so sampling failures harvests the map the way reading published source does
// on Aptos. Every entry was observed. It carries the answer across to the times
// the same program hits the same code and stays quiet.
//
//   THE CEILING, MEASURED, AND IT IS THE MAIN THING TO KNOW: harvesting can only
//   ever reach ~10% of Solana failures (674 self-named occurrences against 6,148
//   never-named, across 57,095 transactions). The bias is structural, not a
//   sampling problem: it finds only programs that ALREADY tell you, and the ten
//   biggest sources of failure never print their error at all. Jupiter's 6001
//   alone was 624 occurrences and is unreachable this way.
//   The on-chain IDL reader (idl.ts) was built for exactly this and did close
//   the biggest single gap, Jupiter's 6001. See the TWO CEILINGS note below for
//   where it stops.

// pubkey.ts — base58, an ed25519 on-curve check, findProgramAddress and
// createWithSeed, by hand and with no dependencies. Reaching the IDL needs
// exactly this much and @solana/web3.js would be a large runtime dependency in
// a package that otherwise only makes HTTP calls. A PDA is DEFINED as an
// address that is not a valid curve point, which is what makes it unsignable.

// idl.ts — fetchIdl(program): ok | not_published | unavailable
// Anchor writes the IDL ON CHAIN at createWithSeed(pda([], program),
// "anchor:idl", program): 8 discriminator + 32 authority + 4 u32 LE length +
// zlib. `not_published` is a FINDING (many programs legitimately have none);
// `unavailable` is not, and callers must tell them apart. Both public
// registries are dead (anchor.projectserum.com, api.apr.dev, verified
// 2026-09-07), so this is the only source left.

// TWO CEILINGS, BOTH MEASURED. READ BEFORE PLANNING WORK HERE.
//   1. HARVESTING tops out near 10%. It only finds programs that ALREADY print
//      their errors, and the ten biggest sources of failure never do.
//   2. THE IDL closes the biggest single gap and then hits its own wall: of the
//      35 programs accounting for the most failure, only THREE published one.
//      Jupiter was one of them, which mattered enormously (6001
//      SlippageToleranceExceeded, 624 occurrences, unreachable by sampling).
//   Together: 19% of the harvested corpus, 37% of live failures explained, with
//   the program identified on 100%. The remainder (NA247 661, Dhpy 619, Prism
//   487, 7JwTi 449) publish nothing at all and are unreachable by any automated
//   route. Closing those needs the protocol's own docs or the protocol itself.
//   Do not plan on more sampling or more IDL fetching moving these numbers.

// index.ts
isSolanaChain(chainId: string): boolean
```

### Solana in AI tools
`packages/ai/src/tools.ts` branches on `isSolanaChain(wallet.chainId)`:
- `get_wallet_balance` → `getSolanaWalletBalance`
- `get_recent_transactions` → `getSolanaRecentTransactions`
- `get_transaction_by_hash` → `getSolanaTransactionBySignature` (accepts signature string)
- `get_contract_transactions` → `getSolanaRecentTransactions(programAddress, programAddress, limit)`

### Solana in the widget
`apps/app/app/widget/WidgetApp.tsx` detects Solana projects via `config.chains.includes("solana")`.
Phantom detection: `window.phantom?.solana || window.solana` (supports both new + legacy injection).
Connect flow: `phantom.connect()` → `resp.publicKey.toString()` → `chainId: "solana"`.

### Solana in the dashboard
ABI Manager relabels to "IDL" for `chain === "solana"`. "Check block explorer" → "Check Anchor registry".
`refreshContractAbi` in `contracts.ts` branches to `fetchIdlFromRegistry` for Solana contracts.

---

## packages/aptos

Source: `packages/aptos/src/`. Chain ID string: `"aptos"` (not hex). Move-VM L1, so a separate chain family like Solana — NOT another EVM chain. No Moralis/Etherscan coverage; built entirely on Aptos's own **fullnode REST** (`https://fullnode.mainnet.aptoslabs.com/v1`) + **Indexer GraphQL** (`https://api.mainnet.aptoslabs.com/v1/graphql`). Public/keyless, but set `APTOS_API_KEY` (Aptos Build, Bearer) to raise rate limits — `aptosAuthHeaders()` threads it to both fullnode and indexer. Spec: `docs/superpowers/specs/2026-07-24-aptos-integration-design.md`; plan: `docs/superpowers/plans/2026-07-24-aptos-integration.md`.

### Key exports
```ts
// fullnode.ts — REST: aptosFetch (10s timeout + single 429 retry, honors Retry-After),
//   getLedgerInfo, getAccount (via 0x1::account::Account resource — AIP-115 made the
//   plain /accounts endpoint return a synthetic stub, so it can't signal non-existence),
//   getAptosModuleAbi (single-module + list overloads; list PAGINATES via x-aptos-cursor,
//   limit=100, 6-page cap — Decibel has 91 modules), getAptosTransactionByHash(hashOrVersion, errmap?)
//   (numeric → /by_version; attaches decodedAbort on failure), viewFunction, getAptosNetworkStatus.
//   formatUnits/microsToIso are no-throw-guarded.
// indexer.ts — GraphQL: getAptosWalletBalance (current_fungible_asset_balances, unifies
//   legacy CoinStore + FA standard; APT detected by coin type OR 0xa+symbol), 
//   getAptosRecentTransactions(addr, moduleAddr?, limit, errmap?) (hydrates versions via fullnode,
//   threads the errmap so history failures decode with protocol reasons), diagnoseAptosWallet.
//   ALL client fns return null on FETCH FAILURE (distinct from empty) so the AI never reports
//   "empty wallet" during an outage.
// abort.ts — decodeAbort(vmStatus, errmap?): Move-abort decoder. std::error category via BigInt
//   (never >>, which truncates u64), FRAMEWORK_ERRORS table (0x1/0x3/0x4), name-fallback lookup
//   (fullnodes embed the constant name), honest module+code framing for unmapped codes. Never throws.
// errmap.ts — PROTOCOL_ERRMAPS (Decibel from its SDK error-reference docs; PancakeSwap/Amnis
//   harvested from on-chain PackageRegistry source; Thala observed codes). errmapFor(watchedContracts)
//   unions entries by watched-contract ADDRESS (not pinned module). Framework table is inside decodeAbort.
// names.ts — ANS: resolveAptosName / reverseAptosName (.apt) via the Indexer's
//   current_aptos_names table (the public aptosnames.com REST API was sunset 2026-04).
// address.ts — isAptosAddress (0x + 1-64 hex), normalizeAptosAddress (pads to 64).
// index.ts — isAptosChain(chainId): boolean.
```

### Aptos in AI tools
`packages/ai/src/tools.ts` branches EVERY `isSolanaChain` dispatch site with an `isAptosChain` arm (wallet balance/txs, tx-by-hash, contract info/functions/state/data via module ABIs + `viewFunction`, network status, wallet diagnosis). Tools without an Aptos equivalent (approvals, allowance, token safety, sanctions, estimate) return an honest execution-time note, never EVM data. **Tx-hash routing:** Aptos hashes are `0x`+64hex — format-identical to EVM — so `get_transaction_by_hash` queries the Aptos fullnode in PARALLEL with the EVM fan-out when the session/contracts involve Aptos; all-numeric input short-circuits to Aptos (a version). Actions (execute) are EVM-only — excluded for `"aptos"`.

### Aptos in the widget / dashboard
Widget (`WidgetApp.tsx`): Petra/Martian connect (`window.aptos ?? window.martian` → `connect()` → `chainId "aptos"`); missing provider falls through to address-paste (fixes the Solana silent-no-op dead-end). Chat route accepts `0x`+1-64hex wallet addresses only when `chainId === "aptos"`. Dashboard/demo-creator: chain-discriminated address validation + optional `WatchedContract.moduleName` (Aptos module scoping); `AddContractDialog` peeks modules via `peekAptosModules` (a Select, not free text); `AbiManager` relabels to "Move module ABI (on-chain)". Chain registry: `"aptos"` in `SUPPORTED_CHAINS`, unpaused (Task 13).

### Demo protocol
Decibel (Aptos Labs' on-chain perpetuals DEX) is the flagship demo target — mainnet package `0x50ead22afd6ffd9769e3b3d6e0e64a2a350d68e8b102c4e72e33d0b8cfdfdb06`. Its app CSP blocks the bookmarklet, so demos run on the widget preview / share page. Errmap voiced in perp-trader language.

### Delegated-trading history merge (Decibel session keys)
Decibel orders are signed by a delegated session key and execute against the trader's subaccount OBJECT, so the wallet's indexer history is empty for active traders. `getAptosRecentTransactionsMerged(accounts, moduleAddr?, limit, errmap?)` (indexer.ts) queries `account_transactions` for wallet + protocol account, dedupes/merges by version, hydrates only the top N, and tags each tx with `activityOn` labels. `resolveProtocolAccountAddress(adapter, wallet)` (protocols.ts) is the lightweight wallet→account resolver (`ok`/`none`/`failed`). Wired in `packages/ai/src/tools.ts`: `get_recent_transactions` merges when `adapterFor(watchedContracts)` matches (with a model note covering session-key senders + keeper-batch fills), and `diagnose_wallet` passes the protocol account into `diagnoseAptosWallet(address, extraAccounts?)` so failure counts cover both. Subaccount history includes keeper/oracle txs that touched the subaccount (fills, funding) — annotated, not filtered.

### Public Aptos demo page
`apps/web/app/check/aptos` — Move-native /check variant (PancakeSwap-on-Aptos preset, Petra/Martian connect + address paste, Aptos teal accent, no Aptos logo lockup by choice: reads as a collaboration claim). Chats through the normal publicDemo path with `chainId: "aptos"`, key from `NEXT_PUBLIC_APTOS_DEMO_WIDGET_KEY` (web Vercel project) with a `?key=pk_…` override for smoke-testing. No API changes; the EVM-only inspect/Turnstile branch does not apply (session cap 8 + per-IP/key rate limits do). Kept OUT of the Aptos BD email deliberately.

### Aptos Build → Geomi rename
The developer API gateway rebranded: build.aptoslabs.com redirects to geomi.dev (beta). `APTOS_API_KEY` comes from there; anonymous fullnode/indexer access is limited to 40k compute units per 300s per IP (hit twice during dev), so the key is demo-critical in Vercel.

---

## packages/sui

Source: `packages/sui/src/`. Chain id string: `"sui"`. Move, so it rhymes with
Aptos, but it tells you LESS at every step and the package exists mostly to be
honest about that. Keyless: **Sui's own public fullnode no longer serves JSON-RPC
at all** (verified 2026-09-07, every method), so this rides on `sui-rpc.publicnode.com`
and `rpc-mainnet.suiscan.xyz`, overridable with `SUI_RPC_URLS`.

### The failure census that shaped it (4,122 mainnet transactions, 150 checkpoints, 2026-09-07)
420 failed, **10.19%**, close to Solana's rate and roughly twenty times Aptos's.
344 were Move aborts. **76, a full 18%, were not**, and every one of them used to
reach the user as "a status this decoder does not recognise". They are
`InsufficientCoinBalance` (70) and `InsufficientGas` (6), both structural Sui
statuses needing no protocol knowledge at all.

### Three things Sui does not give you
1. **No name in the abort.** Aptos embeds the constant (`EPRICE_CROSSING(0x1)`); Sui gives a bare integer.
2. **No constants on chain.** `sui_getNormalizedMoveModule` returns structs and functions and no constants field, so unlike Aptos's `PackageRegistry` there is no on-chain route to a code's meaning. Every Sui error map comes from published source.
3. **No `std::error` category.** An unmapped Aptos code still yields "invalid state"; an unmapped Sui code yields nothing.

So the honest floor states module, function and number, says the package
publishes no description, and stops. Do not "improve" that away.

### A package upgrade republishes at a NEW address (the load-bearing one)
Both versions stay live and apps migrate at their own pace, so the abort reports
whichever runtime address ran. Measured: DeepBook aborts arrived under **three**
addresses (`0x0e735f8c`, `0xb29d83c2`, `0xcaf6ba05`) inside a single
150-checkpoint window. A map keyed on the address you saw today explains a third
of them and, after the next upgrade, none.

`resolveOriginalPackage` (`package.ts`) reads the module's own `address` from
`sui_getNormalizedMoveModule`, which is the ORIGINAL published id and does not
move. All three resolve to `0x2c8d603b…`. Maps are keyed on that. Tri-state, and
`unavailable` must never collapse into `unknown`: "we could not ask which
package this is" and "this package publishes no description for that code" read
identically to a user and have opposite fixes. `decodeWithOrigin` in `client.ts`
pays for the lookup only when there is a map, the first pass missed, and the
abort names a package; resolutions are cached process-wide and capped per list.

### The error map (`errmap.ts`)
DeepBook v3 only, 91 constants across 14 modules, **harvested mechanically** by
`scripts/harvest-deepbook.ts` from Mysten's published Move source into
`scripts/deepbook-errors.json`, which is checked in as evidence. The English is
ours, the mapping is theirs, and `errmap.test.ts` fails if the two drift or if a
constant loses its entry. `SUI_ERRMAPS` is offered on EVERY Sui project, not
only DeepBook's: it is keyed on DeepBook's own original package id so it cannot
collide, and aggregators route through DeepBook constantly.

Live-verified end to end (`scripts/verify-live.ts`): a real
`balance_manager::withdraw_with_proof` code 3 at the upgraded address
`0xcaf6ba05…` resolves to `EBalanceManagerBalanceTooLow` and explains that
DeepBook funds sit in the balance manager, not the wallet.

### `InsufficientCoinBalance`: where the shortfall was
The status names a command index and NOT a coin. The transaction's own command
list (`showInput`, already requested) says what that command was, and for
`SplitCoins`/`MergeCoins` where its coin came from: `Input`/`GasCoin` means the
sender's own wallet, `Result`/`NestedResult` means **produced earlier in the same
transaction**. Telling somebody their wallet was short when a swap earlier in
their route returned less than expected is precisely the confidently wrong answer
this codebase exists to refuse. `coinOrigin: null` means NOT READ, and the
sentence is omitted rather than guessed. Never imply the coin was SUI.

### Net gas can be negative
Computation + storage less the storage rebate, and a transaction that frees more
storage than it takes ends up net negative (observed live at -0.0008 SUI on a
FAILED transaction). `gasUsed` keeps the signed net; `gasFormatted` says what
happened to the balance instead of printing a minus sign beside "only the gas
was spent", which cannot both be true.

### Statuses are only those observed live
`MoveAbort`, `InsufficientCoinBalance`, `InsufficientGas`. The stack emits others
(argument errors, unused values, object not found); we hold no real payload for
them, so they take the floor rather than wording invented from the type
definition. **Do not add a branch without a captured example.**

### What is not built
Protocol maps beyond DeepBook. The rest of Sui's failure volume is obfuscated
arbitrage packages (single-letter modules, `h86261::h8b64d`) whose codes are
undocumented by design, plus a handful of AMMs whose source would have to be
found first. `scripts/verify-live.ts` and the census script are the tools for
deciding whether a given one is worth mapping.

## packages/stellar

Source: `packages/stellar/src/`. Chain id string: `"stellar"`. Not EVM, not Move.
Keyless on both endpoints it uses, and **the most explainable chain we read**.

### Why it was built first, out of the scoped order
Census of 1,200 live mainnet transactions, 2026-09-08: **296 failed, 24.7%**, the
highest rate of any chain we have measured (Sui 10.2%, Solana 9.5%, Monad 4.7%,
Aptos ~0.5%). And it is not a bot fleet: an earlier window showed **874 distinct
source accounts across 1,200 transactions**, busiest only four, where Aptos had
one market maker at 85% and Sui's failures were obfuscated arbitrage packages.
These are real users failing.

**77% of every failure is one thing: a path payment refused on slippage.**
`PATH_PAYMENT_STRICT_RECEIVE_OVER_SENDMAX` and `PATH_PAYMENT_STRICT_SEND_UNDER_DESTMIN`.
Note they share the number -12 and mean OPPOSITE things, so getting the operation
type wrong tells the user the reverse of what happened.

### Two endpoints, both keyless, and they answer different questions
- **Horizon** (`horizon.stellar.org`): full history, account balances, a single
  transaction record. This is the read path.
- **Soroban RPC** (`mainnet.sorobanrpc.com` + two others, all verified healthy on
  the same ledger): `getTransactions` returns a whole ledger range with statuses
  in ONE call, which is what makes the census cheap. Override both with
  `STELLAR_HORIZON_URLS` / `STELLAR_SOROBAN_URLS`.

> **A GET against a Soroban RPC returns 405 and looks like a dead endpoint.** It
> is JSON-RPC and wants a POST. That mistake put "no keyless Soroban RPC" in the
> scoping doc as a blocker and nearly cost Stellar its place in the build order.

### The XDR decoder, by hand and with no dependency
`@stellar/stellar-base` is a large runtime dependency in a package that otherwise
only makes HTTP calls, and the part that matters is arithmetic on fixed
big-endian 4-byte words. Same call already made for Solana's `pubkey.ts`.

**A FAILURE case in Stellar's XDR is always void**, so a failing operation costs
exactly three words: `opINNER`, the operation type, the code. A SUCCESS case may
carry a payload that has to be skipped to reach a LATER failing operation, and
**21 of the 27 operation successes are `void` or a fixed size** (AccountMerge 8,
InvokeHostFunction 32, CreateClaimableBalance 36), harvested from the XDR rather
than assumed. The six that are not are the DEX operations, whose success carries
a variable-length array of every offer crossed; those stop the walk and it says
so. Adding that skip took coverage from 82% to 98.6%.

**A fee bump carries its inner result inside itself**, so `txFEE_BUMP_INNER_FAILED`
is decoded through rather than sent to the user as "go look at the other
transaction". 16% of failures arrive wrapped that way, and several inner results
are Soroban contract failures, which is the detail the user needs.

**Measured coverage, 2026-09-08:** named the failing operation on **98.8%**, and
held English for **98.8%**, i.e. everything we name. Re-measure with
`scripts/census.ts` before quoting a number.

### The code tables are harvested, never typed
`scripts/harvest-result-codes.ts` reads Stellar's own XDR (`stellar/stellar-xdr`,
`Stellar-transaction.x`): **208 codes across 28 enums**, 27 operation types, the
success payload sizes, and the operation-to-enum mapping read out of
`union OperationResult` rather than derived from names, because the XDR reuses
`ManageSellOfferResult` for `CREATE_PASSIVE_SELL_OFFER` and spells
`ExtendFootprintTTLResult` with TTL capitalised. `scripts/build-codes.ts`
generates `src/codes.generated.ts`; `src/codes.ts` holds OUR English;
`codes.test.ts` fails if they drift.

> **A harvester bug is a silent mistranslation, so the drift test earns its
> keep.** The first version required an uppercase first character, which
> truncated `txFAILED` to `FAILED` and `opINNER` to `INNER`, and that made
> `txBAD_AUTH` and `opBAD_AUTH` the same key in a flat explanation map. Caught by
> the test, not by review.

### Three Stellar concepts do the explaining, and users know none of them
- **Trustlines.** An account cannot hold an asset until it explicitly trusts the
  issuer, and a trustline carries a limit. A payment can fail because the
  RECIPIENT has no trustline or would exceed their limit. **Never describe that
  as a balance problem.**
- **Reserves.** Every account keeps a minimum XLM balance, 1 plus 0.5 per
  subentry, so spendable XLM is balance MINUS reserve and someone can see a
  balance they cannot send. `reserveXlm: null` means NOT COMPUTED, never zero.
- **Time bounds.** `txTOO_LATE` means the transaction expired and, importantly,
  **can never be applied later**, which is what makes resubmitting safe. Say it,
  because the fear is a double send.

### Routing: a Stellar hash is an EVM hash without its 0x
64 hex, no prefix. So the shape can NEVER decide the chain, and the tx-hash arm
is gated on Stellar being in play, exactly like Aptos. Addresses are strkeys
validated with a real CRC16-XModem (`address.ts`), not pattern-matched: a
one-character typo in a 56-character address still looks like an address, and
accepting one means telling somebody their account does not exist when we asked
about an account that was never theirs.

## The widget wallet path (2026-09-08)

**A chain is not shippable when its DECODER is done. It is shippable when a user
can connect.** Sui and Stellar were both finished and both paused for days
behind one missing piece, and it is worth naming because the same trap will
recur: `walletTarget` in `WidgetApp.tsx` was `"solana" | "aptos" | "evm"`, so
either project fell through to the EVM branch and offered the user MetaMask.
That is the identical silent dead end the Aptos work fixed for Solana.

**Sui reuses the Aptos machinery verbatim.** Sui wallets register through the
SAME `wallet-standard:app-ready` handshake, so `discoverStandardWallets` (widget)
and `txidStandardWallets` (loader) are shared. Two differences only: the
connecting feature is `standard:connect` (the generic one) rather than a
chain-specific `aptos:connect`, and a Sui wallet is recognised by its `chains`
list starting `sui:` or by exposing any `sui:` feature. The `this`-binding trap
is the same: call `connect()` ON the feature object or the wallet never settles
and the button hangs with no error.

**Stellar is the one branch that still reads a window global** (`freighterApi`),
because Stellar has no widely adopted wallet-standard registry yet. Freighter's
API changed across versions, so all three shapes are tried and
`requestAccess()` goes FIRST: it is the call that prompts, while the read-only
getters return an error object when access was never granted, which would
present as "no wallet" on an installed, working Freighter.

**The widget and the route must agree on address formats**, and for Stellar they
now agree BY SHARING `isStellarAccount` rather than by a comment saying "keep in
sync". They disagreed once, and the failure mode is nasty: the widget accepts an
address, hides the connect UI because it believes a wallet is attached, and every
message then 400s with no way back. `wallet-formats.test.ts` pins the rest.

**Sui and Aptos addresses are the same shape** (`0x` + up to 64 hex), so neither
is accepted on shape alone: the request has to name the chain. Stellar is the one
CHECKSUMMED address, validated with a real CRC16 in the paste box as well, so a
typo is caught before it becomes a confident answer about somebody else's
account.

**Any change to `widget.js` runs the embed smoke** (`pnpm --filter @txid/app run
smoke:embed`) and carries the `widget` label.

## packages/hyperliquid

Source: `packages/hyperliquid/src/`. Chain id string: `"hyperliquid"`.

**Hyperliquid is TWO systems sharing one address space**, and the distinction is
the whole integration. **HyperEVM** (chain 999) is an ordinary EVM chain and
belongs in `CHAIN_CONFIGS`. **HyperCore** is the perpetuals and spot exchange,
where the product actually is: its own state, its own order lifecycle, its own
vocabulary for why something did not happen, and none of it reachable through an
EVM RPC. This package is HyperCore. One keyless endpoint,
`api.hyperliquid.xyz/info`, overridable with `HYPERLIQUID_API`.

### Why it is the best product fit of the chains we scoped
Every other chain makes us work backwards from a number: a Move abort code, a
Solidity selector, a signed XDR result. **Hyperliquid hands us the reason
already NAMED**, per user, per order, keyless, with no protocol integration to
negotiate.

Measured 2026-09-08 across **15,069 orders from 16 live traders**: 1,122 orders,
**7.4%**, did not stand for a reason the exchange states outright and no support
tool surfaces. `minTradeNtlRejected` alone is 640 of them, and it is a plain user
mistake with a plain fix.

### The read that matters is ORDERS, not fills
A rejected order leaves **no fill, no transaction and no balance change**, so it
is invisible everywhere a user might look. `get_recent_transactions` therefore
returns orders on this chain, which is why the tool arm looks different here.

### Statuses are only those observed live
`open`, `filled`, `canceled`, `triggered`, `minTradeNtlRejected`,
`reduceOnlyCanceled`, `reduceOnlyRejected`, `iocCancelRejected`,
`badAloPxRejected`, `perpMarginRejected`, `insufficientSpotBalanceRejected`,
`rejected`. Hyperliquid documents more. An unseen status takes the honest floor:
`kind: "unknown"`, `reason: null`, and **`isFailure` returns FALSE for it**,
because "Rejected" appearing in a string we have never seen is not evidence.
`statuses.test.ts` asserts in BOTH directions: wording for everything observed,
and nothing invented for anything else.

**`reduceOnlyCanceled` and `reduceOnlyRejected` differ by WHO ended the order**,
which is not recoverable from the name. Telling a trader they cancelled their own
order when the exchange did is a different conversation entirely, so
`exchange_cancelled` is its own kind.

### No scaling, and that is verified rather than assumed
Decibel on Aptos returns fixed-point integers with no units and the model
invented a scale and stated a confidently wrong price. **Hyperliquid does not**:
`entryPx` arrives as `"78857.7"` and `szi` as `"-0.42673"`, already human,
already decimal strings. Everything is passed through untouched, and the test
pins it. Introducing arithmetic here would invent precision the exchange never
gave.

**A position size is SIGNED: negative is SHORT.** `direction` is derived from it
once, in the client, so the model never has to.

**Spot and perpetual balances are held separately**, so funds on the perpetuals
side do not back a spot order until transferred. That is the usual cause of a
balance that looks sufficient and is not. `withdrawable` is lower than account
value whenever margin is in use; they answer different questions.

### An address that has never traded answers cleanly
The exchange responds for ANY address with a zeroed state rather than an error,
so `neverTraded` is computed and reported as a real finding. **Watch the test
data:** `0x1111…1111` looks unused and is not, because people have sent it real
spot balances, so checking against it would "prove" a bug that is not there.
`scripts/verify-live.ts` uses a genuinely untouched address.

### It connects like EVM and it is NOT an EVM chain
HyperCore shares HyperEVM's address space, so the wallet handshake is an
ordinary `eth_requestAccounts` and `walletTarget "hyperliquid"` falls through to
the EVM branch on purpose. **What must not happen is reporting the wallet's own
chain id.** The user's MetaMask may well be on Ethereum while we read their
Hyperliquid account, and the ADDRESS identifies them here, not the network the
wallet happens to be on. `evmConnectChainId()` in `WidgetApp.tsx` is the one
place that override lives; passing the wallet's chain through would send every
read to the wrong place. Same for a pasted address on a Hyperliquid project.

## packages/near

Source: `packages/near/src/`. Chain id string: `"near"`. WASM runtime, Rust
contracts, receipts model. Keyless.

### Why it was built: NEAR tells you WHY, in English
Every other chain we read makes us work backwards from a number: a Solidity
selector, a Move abort code, a signed XDR result, a bare Anchor `u32`. **A NEAR
contract panics with its own message and the runtime carries it verbatim.**

Census 2026-09-08, 149 mainnet transactions: **40 failed, 26.8%**, the highest
rate of any chain we have measured, across 13 distinct failing signers of 29.
Every single failure arrived as ONE shape,
`ActionError/FunctionCallError/ExecutionError`.

    21  v2.ref-finance.near   "panicked at 'E68: slippage error', ref-exchange/src/simple_pool.rs:313:9"
    16  game.hot.tg           "panicked at game_contract/src/lib.rs:439:9:\nMax supply reached"
     3  intents.near          "invalid intent" / "insufficient balance or overflow"

**52% of all failures are one thing: Ref Finance E68**, the same concentration
Stellar has with path-payment slippage.

### So what is left for us to do? Two things, and they are the whole package
1. **Strip the Rust panic machinery.** A user must never see
   `ref-exchange/src/simple_pool.rs:313:9`. It is the contract author's file
   layout, it reads as an internal error rather than something they did, and it
   is the part most likely to make somebody think the protocol is broken when
   their swap simply moved on price. Rust changed its panic format at 1.72 and
   near-sdk adds its own prefix, so **the same failure arrives in three shapes**
   and `stripPanic` holds three patterns. All three were observed in one window.
2. **Translate the code.** `E68` means nothing to somebody whose swap did not go
   through.

**THE HONEST FLOOR IS HIGHER HERE THAN ON ANY OTHER CHAIN.** An unmapped failure
still quotes the contract's own sentence rather than printing a number, so a user
gets "Max supply reached" even where we hold no entry. Verified live through
`executeTool`.

### The error map's provenance is WEAKER than Sui's, and says so
DeepBook's map was harvested mechanically from Mysten's published Move source
with a drift test. **Ref Finance's contracts need a GitHub token**, so
`errmap.ts` is built from failures OBSERVED LIVE plus what the message itself
states. Every key was seen returned; nothing is extrapolated from a code's
neighbours. Keyed by CONTRACT ACCOUNT, because `E68` is Ref's and means nothing
elsewhere: applying one protocol's codes to another is tested against.

### Retention: the Solana finding, on a different chain
`rpc.mainnet.near.org` and `free.rpc.fastnear.com` both served 50,000 blocks back
and answered **UNKNOWN_BLOCK at 200,000**, roughly two days.
`archival-rpc.mainnet.near.org` served **5,000,000** blocks back, keyless. So a
pruning node's "I do not have that" is the same response as "that never
existed". `rpc.ts` puts archival FIRST, and a miss from a list containing no
archival node is `unavailable`, never a finding. `UNKNOWN_BLOCK` is always
unavailable; `UNKNOWN_TRANSACTION` and `UNKNOWN_ACCOUNT` are findings.

> **NEAR NEVER REPORTS A TRANSACTION AS MISSING. IT TIMES OUT.** Measured
> 2026-09-09 against a well-formed hash with one character changed: both
> `archival-rpc.mainnet.near.org` and `free.rpc.fastnear.com` search for 13 to
> 33 seconds and return HTTP 408 with cause `TIMEOUT_ERROR`. Neither ever sends
> `UNKNOWN_TRANSACTION`, so the `missing` branch is not the one a wrong hash
> actually takes; `UNKNOWN_ACCOUNT` is the cause NEAR does send, and it is what
> lets a nonexistent ACCOUNT be reported as the finding it is.
>
> A node giving up on its own search is not a transport failure, so trying the
> next endpoint pays the same 13 to 33 seconds again. With three endpoints
> configured, a user pasting a wrong hash waited up to **45 seconds** to be told
> we could not check. `TIMEOUT_ERROR` now stops the fan-out. It stays
> `unavailable`, because a search that timed out is not evidence of absence: it
> simply stops costing the user the same wait three times over.
>
> The practical consequence for the product: on NEAR a wrong hash reaches the
> user as "we could not check this" rather than "no such transaction", and it
> takes over ten seconds to say so. That is honest and it is slow, and it is a
> property of the chain rather than of this code.

### Three facts that shape every read
- **NEAR HAS NO ACCOUNT-HISTORY ENDPOINT.** Not a gap in our code, a fact about
  the RPC: listing an account's past transactions needs a separate indexer, and
  no keyless one answered reliably (NearBlocks timed out on every attempt). So
  `get_recent_transactions` returns `unsupported: true` and NO list. An empty
  list would read as "this account has never been used".
- **Storage staking is Stellar's reserve in a different costume.** NEAR charges
  an account for the state it keeps, so part of a balance cannot be sent.
  Measured live: `v2.ref-finance.near` holds 31,090 NEAR of which **1,044 is
  locked** against 104MB of state. `spendableNear: null` means NOT COMPUTED,
  never zero and never "all of it". `storage_amount_per_byte` is read from the
  protocol config at runtime, not hardcoded (1e19 as of 2026-09-08).
- **There is no global fungible-token index.** A balance lives inside each FT
  contract as `ft_balance_of`, so listing holdings means already knowing which
  contracts to ask. FastNEAR keeps that index keylessly and is the only reason
  the list exists. When it fails, `tokensUnavailable` says the list is empty
  BECAUSE WE DID NOT LOOK.

### Routing: two collisions, and a gift
**A NEAR transaction hash is base58 and 43 to 44 characters, which is EXACTLY a
Sui digest.** The shape can never tell them apart, so the arm is gated on NEAR
being in play and sits before the Sui one. Same rule as Stellar and Aptos.

**An EVM address is a structurally VALID NEAR account name**: `0x` plus hex is
lowercase alphanumerics, exactly what NEAR permits. `isNearAccount` says yes,
correctly, and must not be bent. `looksLikeForeignAddress` answers the different
question ("did the user paste the wrong thing") so a MetaMask address in a NEAR
project is refused at the box rather than after a round trip.

The gift: **NEAR account ids are human-readable names** (`alice.near`), so the
paste path is the natural one here rather than a fallback, and the widget's
confirmation message is chain-specific because the usual "I can look up its
balance and transactions" would promise history NEAR cannot give.

## packages/layerzero

Source: `packages/layerzero/src/`. **Not a chain, a message layer**, so it has no
entry in `CHAIN_CONFIGS` and no wallet path. Reads LayerZero Scan
(`https://scan.layerzero-api.com/v1`, no key; override with `LAYERZERO_SCAN_API`).

**The case it exists for:** a user's funds leave one chain in a transaction they
sent, and arrive on another in a transaction they did not send and cannot see.
Between the two, every other tool reports the same useless fact, that the source
transaction SUCCEEDED. "It says it worked and my money isn't there" is where
people conclude they have been robbed, and where they do the one thing that
actually loses money: bridge it again.

**`retryable` is the whole point.** Every in-flight and every unrecognised state
returns `"no"`. Waiting is not retrying, and not knowing is never a licence to
act. The first transfer is still live and a second one lands too.

**Statuses are only those observed live** (100 messages, 2026-09-07): `SUCCEEDED`,
`WAITING`, `VALIDATING_TX`. The stack can emit others; we have not seen them, so
they take a conservative path that states the raw status, refuses to interpret
it, and still says do not send it again. Do not add wording for a status without
a real payload for it.

`getLayerZeroMessages` returns the house tri-state: `ok` / `not_found` /
`unavailable`. The upstream 404s cleanly on a genuine miss (verified), and a 200
with an empty list is treated as `not_found` because it is the same fact. A
lookup that did not complete must never reach a user as "your transfer does not
exist". A leg that has not landed reports an all-zeroes hash upstream; that is
normalised to `null` rather than rendered as a dead explorer link.

Wired into the agent as `check_bridge_transfer` (`buildBridgeTool` in
`packages/ai/src/tools.ts`, registered in both tool lists in `stream.ts`),
offered on every project: a bridge leaves through the protocol's own chain, so
the user asking where it went is asking the protocol's support agent.

## apps/app

### Important patterns

**Server actions** — all follow `resolveProjectWithOwnership(projectId)`:
```ts
async function resolveProjectWithOwnership(projectId) {
  // Auth via Clerk → look up org in Supabase → verify project belongs to org
  // Returns project row with { id, config, org_id }
}
```
Never read `projects` without verifying org membership first.

**Config JSONB** — all per-project settings live in `projects.config` (type: `ProjectConfig` in `apps/app/lib/types/config.ts`). Mutate by reading the full config, spreading the change, and writing back. Revalidate with `revalidatePath("/dashboard/contracts")` etc. after write.

**TypeScript** — `exactOptionalPropertyTypes: true` is set. Never assign `field: x | undefined`. Use conditional spreads:
```ts
// WRONG
{ preloadedAbi: abi }         // if abi could be undefined
// CORRECT
...(abi ? { preloadedAbi: abi } : {})
```

### Key lib files
- `lib/types/config.ts` — `ProjectConfig`, `WatchedContract`, `ErrorGlossaryEntry`, `BrandingConfig`, plan limits, supported chains
- `lib/actions/contracts.ts` — `addContract`, `removeContract`, `refreshContractAbi`, `saveContractAbi`, `clearContractAbi`, `upsertGlossaryEntry`, `removeGlossaryEntry`
- `lib/actions/project.ts` — project CRUD
- `lib/actions/ingest.ts` — doc ingest for RAG
- `lib/supabase/server.ts` — `createServiceClient()`

### Dashboard routes
- `/dashboard/contracts` — watched contracts, ABI/IDL upload, error glossary
- `/dashboard/branding` — widget APPEARANCE only: colours, font, logo, positioning, language
- `/dashboard/beta` — beta programme: readiness checklist, the switches, and the findings testers recorded
- `/dashboard/persona` — how the assistant SPEAKS: tone, custom tone of voice, agent name/avatar, opening message, disclaimer, plus suggested questions (moved off Content)
- `/dashboard/conversations` — conversation history (includes Telegram sessions, prefixed `tg-{chatId}`)
- `/dashboard/docs` — documentation ingest for RAG
- `/dashboard/telegram` — Telegram bot setup (connect/disconnect via BotFather token)
- `/dashboard/embed` — widget installation snippet
- `/dashboard/analytics` — usage stats
- `/dashboard/tickets` — support ticket management
- `/dashboard/upgrade` — plan/billing

### Key components
- `components/settings/ContractList.tsx` — lists contracts; renders `AbiManager` + `ErrorGlossaryManager` per contract
- `components/settings/AbiManager.tsx` — ABI/IDL status badge + check explorer/registry / paste UI (Solana-aware)
- `components/settings/ErrorGlossaryManager.tsx` — add/remove error→explanation mappings
- `components/settings/BrandingForm.tsx` — branding fields including language selector (16 languages)
- `components/settings/TelegramPageClient.tsx` — Telegram bot connect/disconnect UI

---

### Resolution API (`/api/v1/resolve`) and registry
Spec: `docs/superpowers/specs/2026-08-25-resolution-object-spec.md`. `classify()`
in `lib/resolution/resolve.ts` is the whole decision in precedence order;
`registry.ts` is what each code MEANS, and every field is a UI contract.
`Status` includes `indeterminate` (any code whose custody is `unknown`).
TXID-1003 is deliberately not in `NOT_SUBMITTED_CODES` (a timeout does not
prove nothing was sent). TXID-5009 STATE_CHANGED_IN_BLOCK carries the decoder's
`state_dependent`. `lookup_failed` resolves to TXID-9004. A pending cause lives
in four places; `pending-cause-sync.test.ts` fails `tsc` when they drift.
Pre-existing and not yet decided: TXID-3008 (dropped) reports status `failed`
because it sits outside `PENDING_CODES`. The `basis` value `"verified"` means a
chain status was READ, not that the claim is true; renaming it is a breaking
API change held until the deck no longer shows it.

**Escalations during a service update** are parked by `holdEscalation` into
`escalation_deliveries`, due when the notice clears, and delivered by the retry
worker; they used to be recorded and never delivered.

## Programmatic error pages (`/errors`, `/selector`, `llms-errors.txt`)

`apps/web/lib/errors.ts` drives the pages at `/errors/[slug]`, the AI answer feed
at `/llms-errors.txt` and the sitemap, all from one array. Its own rule is the
one to keep: **an entry we cannot explain properly does not ship, because thin
pages hurt every other page here.**

**The non-EVM half is GENERATED, and that is the load-bearing part.**
`lib/chain-errors.generated.ts` is written from the chain packages themselves,
so a published page cannot describe an error differently from the decoder.
`lib/chain-errors.test.ts` is BOTH the generator and the drift guard: it rebuilds
in memory and fails if the checked-in file disagrees.

    UPDATE_CHAIN_ERRORS=1 pnpm --filter @txid/ai test

> **Why generated and not imported:** `apps/web` depends on clsx, framer-motion,
> lucide-react, next and react, and nothing else. Importing `@txid/stellar` so a
> marketing page can render a lookup table would pull a whole chain stack into
> the public site's bundle.
>
> **Why generated and not typed:** the hero chain strip on this site was once a
> second hand-maintained list and was missing Robinhood Chain within an hour of
> it going live. Same mistake, avoided by construction.

**`fix` is OPTIONAL on generated entries.** The chain decoders carry one
explanation which frequently contains the remedy inline ("resubmitting with a
higher fee is the fix"), and inventing a second paragraph for the ones that do
not would be padding, which is the thin-page rule broken in a different way. A
page without a fix says so by omission: the FAQ schema drops that question, the
LLM feed does not ask it, and **the title says "what it means on Stellar" rather
than "and how to fix it"**, because a title must not promise a section the page
does not carry. Generated entries render a "Where this comes from" block instead
(chain, operation, signed result code), which is the context a block explorer
does not give.

**Shipped 2026-09-08: 222 entries across six chains** (Stellar 75, Aptos 65,
Sui 55, Solana 13, Hyperliquid 10, NEAR 4), taking `/errors` from 43 to 265 and
the static build from 164 to 397 pages.

> **THE GENERATOR LIVES IN `packages/ai`, NOT IN `apps/web`, AND THAT IS THE
> POINT.** It imports every chain package, and `next build` type-checks and
> lints anything under the app. `packages/aptos` uses BigInt literals, which
> fail against apps/web's lower TypeScript target, so the same import that was
> fine for four chains broke the web build outright the moment Aptos was added.
> `packages/ai` already depends on every chain package and compiles at the right
> target. apps/web keeps its five dependencies and imports only the GENERATED
> file, which is what the boundary existed for.

> **THE 80-CHARACTER FILTER IS THE INTERESTING NUMBER, NOT THE TOTAL.** Solana's
> `PROGRAM_ERRMAPS` holds 203 codes and only **13** are page-worthy, because
> most entries are the program's OWN terse Anchor string ("Empty route.",
> "Invalid calculation."). Those are worth keeping in the product, where the
> program's own words beat a bare number, and worthless as a page. Sui is 55 of
> 182 for the same reason. **Do not quote the raw errmap sizes as content
> inventory**: the publishable figure is roughly a quarter of them.

Solana additionally dedupes by error NAME: Jupiter's 6001 and 6004 are both
slippage and several programs define the same name, so one page is published
rather than five near-identical ones. Sui slugs on the MODULE, because the
package is a 66-character hex id; Solana carries the program as scope, since the
same code means different things in different programs.

## Docs (two separate systems — don't conflate)

1. **`apps/docs`** — standalone docs site. ⚠️ **NOT DEPLOYED**: `docs.txid.support` does not resolve, so nothing here reaches a user. Verify before writing docs into it. Hardcoded JSX pages: quickstart, dashboard, embed, contracts, api, features. Sidebar: `apps/docs/components/Sidebar.tsx`.
2. **`apps/web/lib/docs.ts`** — data-driven help centre at txid.support/docs (`apps/web/app/docs/[slug]/page.tsx`). **This is the live one.** 17 docs: features (the full capability table), introduction, quick-start, branding, persona, smart-contracts, sub-accounts, knowledge-base, chains, content-blocks, preview, embed, actions, integrations, conversations, tickets, analytics. Linked from the dashboard footer (`apps/app/app/dashboard/layout.tsx`), so a customer can reach it without leaving the product. Block types include `features`, a three-column table whose `status` field (`available`/`optional`/`coming`/`paused`) is REQUIRED, so a capability cannot be listed without stating whether it exists.

When a product fact changes (chains, plans, limits), update BOTH systems plus the marketing FAQ (`apps/web/components/sections/FAQ.tsx`).

---

## Supabase schema (key tables)

> **Production schema drifts.** On 2026-08-04 production was missing FIVE tables,
> the oldest since June: `webhook_logs`, `token_usage`, `action_events`, plus the
> two added that day. Migrations exist in the repo but had never been applied.
> `webhook_logs` being absent is why `tickets` was completely empty:
> `dispatchEscalation` writes to it on every escalation.
>
> **Never assume a migration is applied.** Check before diagnosing anything that
> touches the database:
> ```sql
> select t.name, to_regclass('public.'||t.name) is not null as exists
> from (values ('organisations'),('projects'),('documents'),('conversations'),
> ('messages'),('rate_limits'),('indexing_jobs'),('tickets'),('webhook_logs'),
> ('token_usage'),('action_events'),('case_access_log'),
> ('escalation_deliveries'),('audit_logs'),('org_members'),('doc_sources'),
> ('ticket_events')) as t(name) order by exists, t.name;
> -- COLUMN adds a table check can't see (both load-bearing):
> select table_name, column_name from information_schema.columns
> where (table_name,column_name) in (('tickets','wallet_address'),('conversations','visitor_id'));
> ```
>
> `supabase/RUN_IN_SQL_EDITOR.sql` is a regenerable catch-up file (every
> migration from `20260628000001` onward, guarded so it is safe to re-run).
> The CLI is not linked locally, so the dashboard SQL editor is the route.
>
> **Two migrations were unappliable until fixed** (both repaired 2026-08-04):
> `CREATE OR REPLACE FUNCTION` cannot change a return type, so widening
> `admin_token_usage()` needs a `drop function` first; and `CREATE POLICY` has
> no `IF NOT EXISTS`. Test migrations against a local Postgres reproduction of
> the current production table set before handing anyone SQL to run.


| Table | Purpose |
|---|---|
| `organisations` | Clerk org → internal org mapping |
| `projects` | One per org (currently). Has `config JSONB`, `publishable_key`, `secret_key` |
| `documents` | RAG chunks with `embedding vector(1024)` |
| `conversations` | Chat sessions, `session_id`, `project_id` |
| `messages` | Individual chat turns |
| `tickets` | Escalated issues + findings, `ref` unique constraint, `wallet_address` (asserted, migration 20260811000001) |
| `webhook_logs` | Outbound webhook event log |
| `token_usage` | Per-message input/output token counts; aggregated by `admin_token_usage()` SQL function for the /admin cost cockpit (migration `20260706000003_token_usage.sql`) |
| `case_access_log` | Who viewed/exported/erased a case record. Append-only, no update or delete path (migration `20260803000002`) |

`messages.evidence` (jsonb, migration `20260803000001`) holds the conditions each assistant answer was produced under. See the Case Record section below.

---

## Features built

### No em dashes, anywhere user- or model-facing
- 250 replacements across apps/web, apps/docs, apps/web/public/llms*.txt and packages/ai
- The bulk were in `packages/ai` `prompt.ts` + `tools.ts`: em dashes in the system prompt and tool descriptions taught the MODEL to emit them in answers, which is where the rule actually bites
- Rule: colon after a bold/`<strong>` label, comma otherwise, full stop between two independent clauses. Left alone: code comments, dev-script console output
- Tiers are **Enterprise** and **Evaluation** (150 conversations/month). The word "Free" is retired as a tier name; "no credit card required" removed as a consumer signal

### Transaction decoder
- `packages/blockchain/src/decoder.ts` — replays failed txs via `eth_call` at mined block
- Fallback chain: out-of-gas → Error(string) → Panic(uint256) → 4byte.directory → unknown_revert
- Out-of-gas detected locally (gasUsed ≥ 99% gasLimit) for recent tx list — no extra RPC call
- `decodedRevert` field added to `Transaction` type
- `get_transaction_by_hash` tool label changed to "Diagnosing transaction…"

### ABI upload
- Auto-fetched from block explorer when contract is added
- `AbiManager` component: green/blue/amber badge, paste ABI textarea, re-check button
- Server actions: `refreshContractAbi`, `saveContractAbi`, `clearContractAbi`
- ABIs threaded into decoder at chat time via `knownAbis` map — no extra explorer call per message

### Error glossary
- Per-contract map of Solidity error name → plain English explanation
- Injected into system prompt — Claude uses the explanation verbatim when it matches
- `ErrorGlossaryManager` component for add/remove in the dashboard
- Server actions: `upsertGlossaryEntry`, `removeGlossaryEntry`

---

### Language setting
- `BrandingConfig.language?: string | null` — null/omitted means auto-detect user language
- 16 supported languages defined in `SUPPORTED_LANGUAGES` in `lib/types/config.ts`
- `buildSystemPrompt` accepts `language` param; routes to `buildUniversalRules(language)` in `packages/ai/src/prompt.ts`
- When non-English: AI responds in configured language, may briefly acknowledge user's language before switching
- When null/en: auto-detect from user's messages (default behaviour)

### Solana support
- `packages/solana` — new isolated package (`@txid/solana`) for all Solana tooling
- Chain ID `"solana"` added to `SUPPORTED_CHAINS`; shows alongside EVM chains in contract/chain selectors
- Helius RPC for wallet balance + enriched tx history + single tx lookup
- Phantom wallet connection in widget (detects `window.phantom?.solana` + `window.solana` fallback)
- ABI Manager relabels to IDL for Solana contracts; `refreshContractAbi` checks Anchor registry
- AI tools in `packages/ai/src/tools.ts` branch by `isSolanaChain(chainId)` for all four tools
- System prompt in `packages/ai/src/prompt.ts` has Solana-specific wallet/tx guidance (signature vs hash, Solscan, Phantom error patterns)
- Env var: `HELIUS_API_KEY`

### Public /check demo (marketing site)
- `apps/web/app/check/page.tsx` — "try it live" funnel: pick a curated protocol (Uniswap/Aave/Morpho/PancakeSwap), connect wallet or paste address, chat with the bot scoped to that protocol's real routers. Per-protocol brand theming via `accentVars()`; "Try asking" suggestion chips before the first question.
- Curated contracts hardcoded + on-chain-verified in `apps/app/lib/demo-protocols.ts`; the chat route expands `demoProtocol` to them (inspect mode in `apps/app/app/api/chat/route.ts`).
- Demo recognition: `isDemo = isDemoKey(key) || plan === "demo" || config.publicDemo === true`. The **`publicDemo` config flag** (toggle in /admin, `setProjectPublicDemo` in `lib/actions/admin.ts`) is the robust path: it exempts the project from the domain allowlist without env mirroring or a plan change.
- Abuse protection: invisible Cloudflare Turnstile + hard 3-messages-per-IP-per-24h rate cap (durable only with Upstash) + 5-message session cap.

### Admin console (apps/app /admin)
- Admin-gated by `ADMIN_EMAILS`. Projects table with per-project plan dropdown + Public demo toggle; token usage / est. cost columns fed by `admin_token_usage()`.
- `/admin/roadmap` — product roadmap board (data in `lib/roadmap.ts`, localStorage statuses/notes). `/admin/eval` — eval harness (`lib/eval.ts`).

### Demo creator (admin-only, sales tool)
- `/admin/demos` (`DemosManager`) — pre-build a themed demo widget per prospect. Actions in `lib/actions/demos.ts` (admin-gated via ADMIN_EMAILS): create/list/rename/delete/updateDemoConfig/addDemoContract. Demos are real `projects` rows under a sentinel **"Demos" org** (`clerk_org_id = "internal-txid-demos"`), `is_active: true` + `publicDemo: true` (works on any origin, no domain check), kept out of any customer org. `assertDemoProject` scopes every mutation to that org so admin actions can't touch real projects.
- Multi-project is possible because the "one project per org" rule is only a soft convention in `getProject()` (reads the first row); the schema already allows N projects per org.
- **Launch = a bookmarklet** per demo (inject `app.txid.support/widget.js?data-key=<key>` onto any page) — drag to toolbar, click on a prospect's live site during a call. React strips `javascript:` hrefs, so the anchor's href is set imperatively via a ref (see `BookmarkletLink` / `DemoBookmarklet`).
- **Public share page** `txid.support/d/[key]` (`apps/web/app/d/[key]`, noindex) — the prospect drags the same bookmarklet from there to try the demo on their own site, no account (publicDemo makes it work).
- Covers branding + watched contracts (real on-chain diagnosis) + **docs/RAG** (`addDemoDocs` crawls + embeds the prospect's docs into the demo's knowledge base). The crawl+embed core was extracted to `lib/ingest-core.ts` (`crawlAndIngestCore`, auth-free, NOT a server action) and is shared by both the org-scoped `crawlAndIngest` action and the admin `addDemoDocs` — same proven pipeline, two auth wrappers.

### Support pages (`/desk/[link]`, managed at `/admin/desks`)
One private page per protocol, for that protocol's own support team: paste a customer's wallet or transaction, get what happened and a reply to send. Rules only, no AI calls. Migrations `20261216000001_support_desks.sql`, `20261217000001_support_desk_branding.sql` and `20261218000001_support_desk_usage.sql`.

- **It says what a transaction DID, not that it worked.** `packages/blockchain/src/tx-story.ts` reads the facts (every token movement, the wallet's own change in coins, what kind of thing the events say it was, the fee) and `lib/desk/story.ts` turns them into words; `lib/desk/read-story.ts` gives Aptos the same shape. Facts come from what left and entered the wallet. The events only choose the verb.
- **Whose transaction it is matters more than who sent it.** A smart wallet's action and a signed order (CoW Swap, UniswapX) are sent by somebody else. `owner()` names the customer, from known contracts only, because anyone can emit the event. Several customers in one transaction is null: the page says it can't tell.
- **The wallet's change in coins is only believed when it sent nothing else in that block.** Otherwise it is null, and the page says it couldn't check.
- **A token's name goes in a reply only if it looks like a name.** Tokens called "Claim at evil.com" exist, and the reply is in the team's voice. "Add this token" is said only for one with a known price or on the protocol's list.
- **Dollar values are decoration**, from DefiLlama's free price history: token address and time only, never the wallet or transaction. Two sides of a swap that disagree by more than 20% show no dollars.
- **The link is the credential.** No login. `makeLink` adds 16 unguessable characters; "New link" in the admin page retires a leaked one. Off and unknown links both 404. `noindex` is sent as a meta tag AND an `X-Robots-Tag` header, and the referrer is withheld so an explorer never sees the address.
- **What is recorded:** that the page was opened or used, the network, the kind of result, our own TXID code, and how long it took. Never the wallet, transaction or pasted text, and the database refuses a code or result that isn't one of ours. Our own visits are stored with `by_operator` and left out of every usage figure. `opened` comes from the page's own script, so a link preview doesn't count; a status check that isn't a visit must not send `opened: true`.
- **A page gets 100 lookups a month** (`DESK_MONTHLY`, or `support_desks.monthly_limit` for one page), from the 1st in UTC, counted from the events themselves by `leftThisMonth`. Measured 17 Dec 2026: a transaction lookup averages 50 node calls and a wallet 134, so about $0.0005 and $0.0014 on a paid node, and nothing on the free ones. Our own example, a mistyped paste and a network that didn't answer don't use one up, and a count we can't read lets the lookup through. Wanting more than the limit is recorded as `limited`: it is the clearest sign a team is ready to talk.
- **The bookkeeping doesn't hold up the answer.** The two rate limits are checked together, and the usage row is finished after the answer has gone (`waitUntil`). The page's limit is keyed by a fingerprint of the link, never the link itself.
- **A page can ask the networks at most 10 times its limit in a month**, whatever the answers were (`startAsk`). An incomplete answer, the example and a transaction opened from a list aren't charged to the team, so this is the only thing that bounds them. The row is written BEFORE the count, so a burst can't all get in before any of it is counted.
- **No prices on the page.** It says the limit, that it's free, and that paid plans exist.
- **The page needs `fetchCache = "force-no-store"`.** With `force-dynamic` alone Next kept the first database answer, so a page that had been switched off, or whose link was replaced, still opened.
- **`/admin/desks` figures** are worked out in `lib/desk/usage.ts` from `support_desk_usage()`, which returns ONE json value because the API cuts a list at 1,000 rows without saying so. A null `usage` means it couldn't be read, never "nobody used it". A page nobody has been sent that has no contract list shows as "Can't contact yet" (`statusOf`), worked out rather than stored, so it clears itself when a list is added.
- **It is TxID's page, in TxID's look**, with the protocol's logo and name beside ours (`app/desk/desk.css`, scoped to `.desk`; `desk-look.test.ts` checks contrast). Green means it worked, red failed, amber not settled. The `accent` and `background` columns are no longer read. The top strip says it is a private page and the footer says it is made by TxID, not an official site. Keep both.
- **Logos live in the database, not here.** They are small PNG, WebP or JPEG data URLs (never SVG, which can carry script). Using one anywhere public needs written permission.
- **"Is this address really theirs?"** Pasting a contract checks it against the page's list. On the list is a yes. Off the list is never a no: the list is only as complete as its source, so nothing here calls an address fake. `contracts_source` and `contracts_checked_on` are shown beside the list, and the date moves only when the list or source changes. Limit 150 per page.
- **Network status** (`{ pulse: true }`) says whether a network is making blocks. A node that did not answer is "couldn't check", never "down".
- **The contract's own message is shown to the support person in quotes, never put in the reply.** Anyone can deploy a contract whose error is an instruction.
- **`thorough: true` is only passed here.** It asks full-history nodes (`packages/blockchain/src/nodes.ts`) instead of the indexer, so an old failure can be replayed. They are free and refuse under load, so each network has two or three from different companies; a keyed node in `RPC_URLS` goes first and is the real fix. The widget and `/api/v1/resolve` still use the default path.
- **It never asks Moralis.** That quota runs the live widget, and a support lookup must not spend it. `sent-history.test.ts` and `nodes.test.ts` hold that for both the wallet list and the single transaction.
- **A wallet opens on its last ten transactions with the protocol**, worked and failed in one list, newest first (`lastTen` in `lib/desk/recent.ts`). Every failure in it is explained without being asked, two at a time (`inTurns`), with "How to fix it" (`fixFor` in `lib/desk/reply.ts`): the customer's advice, said to the support person. A reason we can't name never says to retry. Everything else is folded below, open when there was nothing of the protocol's, because the problem is sometimes in another app. `readNetwork` keeps the protocol's ten first, so a busy day elsewhere can't push them out. The page asks for a wallet or a transaction and never mentions pasting a contract, though one still gets an answer.
- **Every row says what moved and what it was worth**, not just that it worked. The list shows first, then one `{ tell: [...] }` request reads all ten together (`tellAll`, `readTxStories`) and Details opens with no further request. Nothing half-known is shown in between: where the wallet's own coins might have moved too, the row keeps its plain name until a second, `patient` request has checked. A refusal found on that closer look moves to the failures (`withTold`).
- **Old coin balances are only read when they could matter** (`coinCouldMove`). Free nodes take half a second or more for each, one after another, and a list of ten used to ask for forty. Somebody's change in coins still counts only if they sent nothing else in that block.
- **On Avalanche, Avalanche's own data service is asked first** (`avalanche-data.ts`, free, no key). Measured 17 Dec 2026: five seconds after a transaction it had 13 of 13, the explorer 6. It also lists coins moving inside a transaction, which agreed with the balances on 27 of 27. If it's down, everything goes on as it does on other networks. Its list is joined to the explorer's only where the two overlap.
- **What a call was for is read from its data** (`describeCall`). "Multicall", "Execute" and "Contract call" name the envelope: on one exchange that was about 4 rows in 10. The fingerprints are worked out from each function's definition, and a bundle that did two different things stays unnamed.
- **Recent activity is read from the network itself.** `recentSent` (`packages/blockchain/src/recent-sent.ts`) finds what a wallet sent in the last 3 days, no key: its count of sent transactions goes up by one each time, failed ones included, so it searches for the blocks where the count changed. Checked against independent explorers on 16 Dec 2026: 15 wallets on 5 networks, all the same. Given the newest one an explorer knows, it only searches since then, which took the slowest wallets from 25 seconds to 7.
- **An explorer's list is checked before it is believed.** Free explorers run minutes behind, which is exactly the part people ask about. The wallet's own count says how many there should be, and a list that stops short is topped up from the network.
- **A node can be wrong without an error.** One network's own node ignores the block it is asked about and answers for right now, so every wallet looked idle and every replay used today's state (`NOW_ONLY`). `recentSent` asks each node one question with a known answer before believing it.
- **A replay that succeeds is asked why** (`decoder.ts`, `thorough` only). It runs with no gas limit, so a transaction that ran out of gas inside a call "succeeds" too and used to be blamed on the price. It is replayed with the wallet's own limit, then against the state just after the block, whose error usually names what changed. An error seen only afterwards about a balance or an approval is not believed: the customer may have moved the tokens since.
- **Nodes that are busy are asked once more** (`askNodes`, only when there is more than one). A 429 is "ask again", a 503 is "down".
- **Check a lender's list against its own controller**, not only its docs: `getAllMarkets()` can hold live markets the docs page has missed.
- **Say when something may be missing.** `behind` is a known gap, `unavailable` a silent network, and `since`/`days` is how far back the reading goes. A silent network is never "no transactions".
- **A success can be a refusal.** A smart wallet's action can fail inside a transaction marked successful, and Compound v2 style markets return an error number and emit `Failure(error, info, detail)` instead of reverting, so explorers show Success and nothing happened. `quiet-refusal.ts` reads it, and only when the contract the person CALLED emitted it. The widget and API do not check for this yet.
- **Coverage:** every EVM mainnet plus Aptos, by wallet, transaction or contract. No key is needed.
- `/desk/demo` shows an invented protocol on previews and locally. It is a 404 in production.
- **This repo is public.** Never commit a page link, or a list of who has one.

### Security & trust marketing
- `apps/web/app/security/page.tsx` — /security page for buyer security reviews: Safe-by-design vs Ask-and-verify framing, data handling, subprocessors (keep in sync with /privacy).
- Framing rule: sanctions screening + contract verification are ON-REQUEST tools (user asks, bot checks live and cites source) — never describe them as proactive interception.

### Actions (AI-prepared, user-signed transactions)
- Design doc: `docs/superpowers/specs/2026-07-17-actions-wallet-execution-design.md` (approved after 2-round spec review). Off by default; paid plans only (`demo`/`publicDemo` always excluded); TxID takes NO fee.
- Two sources, one path: swaps via KyberSwap aggregator (`packages/blockchain/src/actions.ts` — quote/build/allowance/preflight, majors map, `NATIVE_TOKEN` sentinel) + allowlisted contract write functions (static-args, non-payable, encoded from stored ABI).
- AI layer: `packages/ai/src/actions.ts` — `prepare_swap`/`prepare_contract_action` tools exist ONLY when the chat route passes an `ActionsContext` (policy gate passed). Per-invocation OFAC screen (fail-closed). `clientAction` payload stripped from model-facing tool results (`stripClientAction`), emitted as `wallet_action` StreamEvent/SSE.
- Policy gate: `apps/app/lib/actions-gate.ts` — toggle + paid plan + geo (fail-closed on missing header; `ACTIONS_GEO_DEV_BYPASS=1` for local) + `walletMode === "connected"`.
- Lifecycle: prepared actions persisted to `action_events` (migration `20260717000001`); approval-gated actions defer the main tx to `POST /api/actions/rebuild` (full re-gate + fresh quote, one 2s retry for RPC lag; sole writer of `expired`). Ack modal → `POST /api/actions/ack` (kind='ack').
- Follow-up contract: widget sends `actionResult {actionId, txHash, status, gasUsed, blockNumber}` to /api/chat — verified against the audit row, EXEMPT from session caps + forced escalation, receipt data injected as ground truth (beats Moralis lag), persisted with an "⚙️ Action update:" marker.
- Widget: `apps/app/app/widget/ActionCard.tsx` — connected-wallet-only, `eth_accounts` match check, approve→rebuild→sign stepper, 60s quote TTL, receipt polling (provider → public RPC fallback), origin note (iframe = wallet popup shows app.txid.support). `walletMode` field added to chat requests.
- Dashboard: `/dashboard/actions` (`ActionsForm`) — master toggle, per-swap USD cap (default $2k, ceiling $25k, 0 = swaps off), per-contract function allowlist with approval annotation (token + amountArg) and admin-name warnings.
- Prompt guardrail appended in chat route when actions enabled: execute-only, never recommend/solicit (SEC Covered-UI posture). Marketing: FeatureGrid card, /security "Actions (optional)" section, pricing Custom line, help-center `actions` doc, docs-site dashboard section.
- GA prerequisite (business): KyberSwap written consent for third-party apps (ToS §8.3(b)(v)).

### Conversation intelligence + team integrations
- Design doc: `docs/superpowers/specs/2026-07-18-conversation-intelligence-integrations-design.md` (2-round spec review).
- **Summaries + auto-tags:** each conversation gets a cached one-line AI summary + `category` (failed-tx/how-to/bug-report/feature-request/account/other) + `sentiment`, on `conversations` (migration `20260718000001`). Generated lazily by `summarizeStaleConversations` (`lib/actions/summarize.ts`) — one-shot per Conversations mount, 8 concurrent Haiku calls, stale rows picked via the `stale_conversations` SQL function (column-vs-column predicate PostgREST can't do). `last_message_at` stamped on both chat + telegram persist paths. Cost recorded to `token_usage`. Replaced the old on-expand `/api/conversations/[id]/summary` (deleted). Conversations page reads new columns via a guarded separate query (deploy-safe before migration).
- **Integrations:** `config.integrations` (server-only secrets, never in `publicConfig` / never sent raw to the client — dashboard derives `{configured}` booleans, write-only secret UI). Adapters + `dispatchEscalation` in `lib/integrations/escalation.ts`: notifications (Slack/Discord/Telegram) + issue trackers (Linear/GitHub/Jira, issue URL written back to `tickets.external_refs`, shown on the Tickets page). Fan-out is `Promise.allSettled` + 5s timeouts; logged to `webhook_logs` (now has a `target` column + nullable `webhook_url` — Slack/Discord URLs are secrets, never logged). Wired into BOTH ticket routes (`/api/tickets` widget-raised AND `/api/conversations/[id]/ticket` dashboard-raised). Dashboard `/dashboard/integrations` (`IntegrationsForm`) with per-integration card + "Send test" (`lib/actions/integrations.ts`). Migration `20260718000002`.

### Append-only tables and `on delete set null` (READ BEFORE WRITING A GUARD)
`on delete set null` is implemented by Postgres as an **UPDATE on the referencing table**. A blanket `before update` guard therefore does not protect the log, it makes deleting the PARENT fail outright, with an opaque "append-only" error a long way from its cause.

This shipped once: `case_access_log` blocked `admin_erase_project()`, so no project that had ever been viewed or exported could be deleted, and GDPR project erasure and demo cleanup were both broken (found and fixed 2026-08-04, migration `20260804000002`). `audit_logs` was written with the same flaw and fixed before it ever ran.

The pattern both tables now use: permit exactly one shape of update, the FK going to NULL with every other column identical, via `to_jsonb(new) - 'project_id' = to_jsonb(old) - 'project_id'`. A reference can be cleared, never repointed, and no content rides along. Deletes stay refused.

### Proactive opener
`lib/session-opener.ts` + `GET /api/widget/opener` (public in middleware). Replaces the widget's old "Wallet connected: 0x… I can look up your balance and transactions now", which announced a capability at the exact moment it could have used one.

**Rules that are not style preferences:**
- **NO AMOUNTS** in an unprompted greeting. Lead with the event ("your last swap didn't go through"), never the number. Amounts are fine once the user engages.
- **NOTHING EVALUATIVE.** The no-advice guardrail binds harder proactively: unsolicited financial commentary is a stronger form of advice than answering a question.
- **Silence is a valid output.** A failed lookup returns null and the plain greeting stands. Returning 204, not an error.
- **Never blocks.** The plain confirmation posts first; the opener is appended only if it arrives and only if the user has not already spoken.
- **Not an LLM call.** Runs on every connect, must feel instant, and would cost money for users who never ask anything.

**v1 scenarios:** `recent_failure` (leads with the decoded cause, not an offer to look), `no_activity` (activation, not support: a wallet that never traded is someone stuck before their first transaction), `active`, and silence. **Deliberately absent: "your transaction is stuck"** because history endpoints return only MINED transactions, so an unconfirmed one is invisible without a hash or mempool access. Roadmap `k-opener-stuck`.

### Conversation source
`lib/conversation-source.ts`. Derived from the session id prefix (`tg-` Telegram, `preview-` preview, else widget) rather than stored, so it works retroactively on existing rows. Badge + filter on Conversations, shown only when more than one source is in use. WHY: Telegram has no wallet and no on-chain tools, so judging its answers by the widget's standard compares two different products.

### Roles (four, enforced server-side)
`org_members` (migration `20260804000003`) + `lib/roles.ts` (matrix, labels, CLIENT-SAFE) and `lib/roles-server.ts` (`currentActor`, `requireCapability`, `rolesForOrg`). **The split is not cosmetic**: importing them together pulls `next/headers` into the browser bundle and fails the build.

Admin / Developer / Support / Auditor, expressed as CAPABILITIES (`settings`, `keys`, `billing`, `team`, `destroy`, `tickets`, `records`) rather than role-name checks. Auditor reads and exports and changes nothing, which is the account to hand an external auditor.

- **Clerk owns membership, we own permission.** No mirroring, so no sync problem. A member with no row takes `DEFAULT_ROLE`.
- **DEFAULT_ROLE is `admin`** so existing teams are not silently demoted on deploy.
- **`currentActor` returns the default when there is NO org row.** `createProject` upserts the organisation, so failing closed there throws "Unauthenticated" at every new signup. Before the org exists there is nothing to protect.
- Cannot change your own role; the last Admin cannot be demoted. Both enforced server-side.

### Docs auto-sync and change detection
`doc_sources` (migration `20260804000004`) holds a content hash + ETag + Last-Modified per page. `crawlAndIngestCore` sends conditional requests, treats 304 as nothing-to-do, and re-embeds ONLY pages whose hash moved. **It also prunes**: a page deleted from the docs used to keep its chunks forever, so the bot answered from documentation that no longer existed, with a citation. An all-304 crawl is a SUCCESS, not the old "no content found" failure. Cron `docs-resync` daily at 03:00; `config.docsSync` opts in.

### Ticket inbox
`ticket_events` (migration `20260804000005`) is append-only on UPDATE and **deliberately NOT on DELETE**: both FKs cascade, so blocking delete would break ticket deletion and `admin_erase_project()`. Same trap as `case_access_log`, different disguise. Records status changes, assignment, notes, and replies sent OUTSIDE TxID (email/CRM) with a channel and URL, because the trail otherwise stops at "escalated". TxID does not send the reply; inbound email capture is not built.

### Multiple companies under one login
**Clerk Organizations, exposed at last.** Every server path was already org-aware: `getProject()` keys on `orgId ?? userId`, `/dashboard/team` invites through the Clerk org APIs, roles live in `org_members`. What was missing was any way to CREATE or SWITCH an organisation, so the whole multi-tenant model was unreachable from the interface.

`<OrganizationSwitcher />` now sits at the bottom of the sidebar. `afterCreateOrganizationUrl="/onboarding"` because a new org has no project and `/dashboard` bounces it there anyway; making that explicit means the flow reads as create the company, then create its project.

**One org, one project, one plan.** The plan lives in `projects.config`, so each company is billed and limited independently. Inviting people into a company is the existing Team page, which always acts on the ACTIVE organisation.

**Requires Organizations to be enabled in the Clerk instance** (Configure > Organizations). Without it the switcher renders nothing, which looks like a broken component rather than a missing setting.

### Team access
`/dashboard/team` invites people through Clerk as `org:admin` or `org:member` (`lib/actions/team.ts`). **Clerk membership is not the permission model**: the TxID role in `org_members` is what every server action enforces, and it is what the team page displays. See "Roles (four, enforced server-side)" above.

Historical note worth keeping: the roadmap claimed "one user per org, no seats, no roles" for months. Two of those three were false, it was quoted to the user, and it delayed role enforcement on the false premise that seats had to be built first.

### Audit log
`audit_logs` (migration `20260804000001`) + `apps/app/lib/audit.ts`. `recordAudit()` NEVER fails the write it accompanies (auditing is a side effect; refusing to save a webhook URL because the log is down is worse than a gap) and **scrubs any metadata key matching `token|secret|key|password|webhookurl|apitoken|apikey|credential`** before writing, so one careless `metadata: patch` cannot put a customer's Jira token in the table we point reviewers at. Record that a credential CHANGED, never its value.

One hook on `updateConfig` covers every config change since they all funnel through it, recording only the changed KEYS. Named hooks on top: `integration.saved`, `escalation.redelivered`, `widget.enabled`/`disabled`. Shown on Account as "Change history". Clerk's `orgId` is a Clerk string, NOT our `organisations.id` UUID: callers pass the internal id, the helper never reads Clerk's.

### Ticket signals: why it reached you, and how founded it was
`lib/ticket-signals.ts`, computed in `getTickets` from the conversation's own messages. Works retroactively on every existing ticket, needs no new instrumentation.

**DERIVED, NOT DECLARED.** Tickets already had a `reason`, but the MODEL picks it from an enum, so it is the assistant's account of why it gave up. `ticketSignals()` reads the evidence instead: `docs_gap` (retrieval matched nothing), `read_failed` (failedLookups), `ungrounded`, `untraceable_figures`, `marked_unhelpful`, `no_answer`, `advice_declined`.

**NO CONFIDENCE SCORE, deliberately.** A percentage is a quantitative claim that must be defended when wrong, and it tells a support lead nothing actionable. "Your documentation does not cover withdrawals" is a task; "62%" is decoration. The badge is instead a `basis`: Verified / From docs / Unverified, taken as the **WORST** across the conversation, because averaging is exactly how the one unverifiable answer disappears.

Sortable by `BASIS_RANK` so the least verifiable reach a human first.

### Service updates (`config.incident`)
The PROTOCOL's own announcement channel, carried by the assistant. **FRAMING IS LOAD-BEARING IN EVERY STRING**: this is not an emergency switch for TxID and nothing may imply the assistant is broken. The customer is telling their users about their product. Copy says "your protocol", "your users", "your message". User-facing name is "service update", never "incident mode".

`activeStatusNotice(config)` resolves expiry ON READ, so a lapsed update stops appearing the moment it lapses rather than waiting for a job. Called in the chat route, the widget-config route and the dashboard.

**Three levels** because a binary switch does not get used for a partial issue, which is most issues: `notice` (message shown, assistant answers normally), `restricted` (holds back on named topics, keeps helping elsewhere, THE ONE TEAMS WANT), `announcement_only`.

**The prompt block is emitted FIRST, above the documentation, and explicitly outranks it.** The docs describe normal operation and are wrong the moment the protocol says otherwise. The model is forbidden from softening it, speculating on cause, estimating a fix time, or reassuring anyone their funds are safe: that is the team's to say.

**Scope beats severity.** "Withdrawals are paused" is actionable; "something is wrong" causes a bank run. Naming topics also means the assistant keeps answering the other 80%, so support load falls rather than rises.

**Auto-expiry is not optional** (default 4h). An update left up for weeks teaches users to ignore updates, costing the channel exactly when it is next needed.

**`POST /api/v1/status`** (Bearer `sk_…`, public in middleware) exists because at 3am the team is in their own runbook, not the dashboard. A control needing a browser session gets used an hour late.

Permission is `tickets`, NOT `settings`: whoever is on support at 3am must be able to reach it. Fully audited (`status_notice.raised`/`cleared`, wording included) which answers "when did you tell your users?" exactly. While one is up, escalations are still RECORDED but not fanned out, because one issue otherwise produces thousands of identical pages and buries the different ones.

### External audit, 2026-08-05 (read before writing a claim on the arch page)
An auditor reviewed `/admin/architecture`. The findings split cleanly and the split itself is the lesson.

**Claims we overstated, all now corrected:**
- "The output is VERIFIED" — numeric sourcing establishes a figure came from a tool result. It does NOT establish a claim is true. Say **sourced**, never verified, until claim-level verification exists.
- "No IP is ever stored" — false at the infrastructure layer. See the Case Record section.
- A service update "outranks anything you know" — as written that arguably included the safety rules. Now explicitly scoped to operational status, and cannot license advice or waive evidence rules.
- Documentation was "authoritative" — a softer boundary than on-chain text, which we treat as hostile. Now stated as data, not instructions, with the chain winning on current state.

**Controls that existed but were undocumented**, so the auditor reasonably read them as absent: prompt-injection defences, the Actions policy chain, tenant scoping, and how append-only reconciles with erasure. **The lesson: an undocumented control does not exist to a reviewer.** The architecture page now has an `isolation` layer covering them.

Roadmap items `a-audit-*` carry the rest: claim-level provenance, the evaluation corpus with "% confidently wrong" as the headline metric, deterministic investigation floors, and docs-vs-chain discrepancy detection.

**The `MATURITY` ladder** (Built / Verified / Live / Proven) exists because "built" and "proven" were doing the same job on the page, and an institutional reader hears the second when you say the first.

### Anti-hallucination: verify the OUTPUT, do not trust the model
The claim is never "it does not hallucinate". It is that the class of error which would actually damage a protocol, **a confident specific wrong NUMBER about a user's own position**, is mechanically checkable, because every legitimate figure came from a tool result or a documentation excerpt.

`lib/numeric-check.ts` extracts every significant figure from the answer and traces it back to `mergeToolEvidence().numbers` (harvested from raw AND humanized forms) or the retrieved context. Untraceable figures land in `evidence.unverifiedNumbers`.

**Substring matching, not equality, and that is deliberate.** The model is SUPPOSED to format and round, so "$63,695.70" quoted from a raw `63695700000` shares a digit prefix rather than matching. Requiring equality would flag every correctly formatted number, the signal would be noise, and it would get switched off. Verified against realistic answers including that exact case.

**WE STREAM, so nothing here can suppress an answer.** The check finishes after the last token. **No caveat is appended to the answer** (removed 2026-08-07: it misfired on correct answers twice in one afternoon, and a warning under correct answers teaches people to ignore warnings). `grounding` and `unverifiedNumbers` are still computed and written to `messages.evidence`, still drive the `untraceable_figures` and `ungrounded` ticket signals, the basis badge and the gaps view. The team sees every one; the end user no longer does. Earning the user-facing warning back needs claim-level provenance (roadmap `a-audit-*`).

Roadmapped, not built: policy checks as code (`c-policy-code`), intent classification used to RAISE the evidence bar rather than shortcut it (`k-intent-gate`).

> **`grounding: "verified"` was claimable off reads that all failed, found
> 2026-09-08.** The route computes it as `merged.anyReadSucceeded ? "verified"
> : …`, and `anyReadSucceeded` keyed on `ok`, which only means the JS call did
> not throw. An arm that CATCHES a chain outage and honestly returns
> `{ lookupFailed: true, error }` did not throw, so a conversation in which
> every chain read failed, each one handled correctly, was recorded as
> `verified`. **The better-behaved arm produced the wronger record**, which is
> why it hid: an arm that simply THREW was already correct, because a thrown
> call is `ok: false`.
>
> A read now counts only when it CONTRIBUTED something, a source or a figure. A
> pure failure report carries neither. A PARTIAL read still counts, because data
> did come back: the Stellar balance arm marks itself when the reserve cannot be
> computed while returning the balance, and that answer is genuinely grounded.
> Same overstatement the external audit flagged on `basis`, in a different field.

### Provenance: `evidence.sources` and `evidence.grounding`
Every named thing an answer rested on, as a typed list (`EvidenceSource` in `packages/ai/src/evidence.ts`): `documentation` (with `version` = the `doc_sources` content hash, so "documentation vX" is real and checkable), `contract`, `transaction`, `price`, `position`, `parameter`.

**`transaction.origin` is load-bearing.** `user_supplied` (scraped from the user's own message by `userSuppliedHashes`) versus `looked_up` (found by a tool). A hash the user pasted is a claim about their history; one we found is a finding of ours. Merging them misrepresents who asserted what, which is what a dispute turns on. Shown in amber in the dashboard.

**`grounding` is COMPUTED, never self-reported:** `verified` (a live read succeeded) / `documented` (retrieval matched, no chain read) / `ungrounded` (neither). A model asked to rate its own confidence says it is confident, and the one answer you need flagged is the one it feels sure about. Ungrounded answers get their own bucket in the gaps view, which is the "flag it to the admin" mechanism.

### Retrieval evidence
`messages.evidence.retrieval` carries `matched`, `topScore`, `dropped`, `contextChars`, `sources`. WHY: an answer weakened by docs that do not cover a topic and one weakened by docs that cover it badly are identical in a transcript and have opposite fixes. `dropped` matters because a chunk cut by the 24k char budget looks exactly like one that was never retrieved. `contextChars` is prompt spend on every message, so the 24k budget and 0.35 threshold are now tunable against data rather than guesses. Surfaced as "Documentation coverage" in `GapsPanel`. Doc gaps are deliberately NOT counted in `withProblems`: a user can be well served from chain data while the docs covered nothing.

### Branding vs Persona (one form, two routes)
`BrandingForm` takes `section: "design" | "persona"` and renders only that half. **Both halves stay in ONE component deliberately**: they edit the same `branding` object through one debounced `updateConfig(projectId, { branding })`, which writes the WHOLE object. Two components each holding their own copy would mean whichever saved last silently reverted the other's fields. Only one section is mounted at a time because they are separate routes.

`BrandingPageClient` is shared by both and keeps the live `WidgetPreview`, which already reacts to agent name, avatar and opening message, so the persona fields are visible while being edited. Its `children` render under the form in the left column, which is how `/dashboard/persona` adds the suggested-questions card without losing the sticky preview.

Suggested questions moved off `/dashboard/content`: they are what the assistant OFFERS to say, which belongs with how it speaks, not with the widget's content tab.

### Beta programme (`config.beta`)
Running the assistant for TESTERS rather than customers. **Its own page at `/dashboard/beta`**. Off by default.

**The sidebar item is HIDDEN until a programme exists**, so the menu is not carrying a feature most protocols never use. That creates the obvious trap of a switch you can only reach after flipping it, so the way IN is `BetaStartCard` on Overview, which every project sees and which disappears once a programme exists. Gated on `beta.enabled`, NOT on `activeBeta`: a programme past its end date must stay reachable or the results vanish the day it finishes.

**Findings are excluded from the support inbox.** `getTickets` filters out `reason` in (`feedback`, `bug`) with a NULL-safe `.or("reason.is.null,and(reason.neq.feedback,reason.neq.bug)")`. A tester saying "the fee display is confusing" is not waiting for a reply, and mixing the two turns the queue into a suggestions box. Findings live on their OWN page, **`/dashboard/findings`** (sidebar label "Findings", under Monitor, renamed from "Tester reports" which did not fit), not on `/dashboard/beta` (that is setup only).

**Feedback and bug reporting are INDEPENDENT switches** (`config.beta.feedback`, `config.beta.bugReports`). `betaControls(beta)` in `lib/types/config.ts` resolves them: an undefined `bugReports` INHERITS `feedback`, so every project configured before the split is unchanged. The widget shows the three-mode row (Support/Bug/Feedback) only when `.any`, and each pill only when its own switch is on; the prompt emits the feedback and bug instruction blocks independently, so the model never offers a route the widget is not showing. Two openers, `FEEDBACK_OPENER` and `BUG_OPENER` in `lib/finding-openers.ts`, shared by widget and dashboard (`findingKindOf` reads the FIRST user message to label a thread). Bug reports ask at most two questions (what + where) and NEVER for browser/wallet/network/hash, because the report already carries all of it.

It started as a toggle at the bottom of the Persona page and that was wrong: the capability was never a workaround (it layers exactly like `incident`), but a master switch under somebody else's heading reads as one, and nobody finds it. The page is ordered as the SETUP ITSELF, readiness first, because the failure that would actually embarrass a protocol is an assistant that opens itself in a tester's face and has nothing indexed to answer from.

**NOT A MODE, and the interface never calls it one.** `projectMode` values REPLACE each other, so a beta mode would swap out support mode and take the transaction diagnosis with it, which is the most valuable thing a tester can be given. It layers on top, exactly like `incident` and `subaccounts`.

`activeBeta(config)` resolves `endsAt` ON READ, same as `activeStatusNotice`. A finished beta stops behaving like one the moment it ends, not when a job notices. The dashboard card says so itself when the date has passed, because the settings still render.

**Auto-open splits decision from enforcement.** The widget DECIDES (only it has read the project config) and posts `txid-autoopen`; `widget.js` ENFORCES, owning the once-per-tab `sessionStorage` flag, the `innerWidth <= 440` exclusion and the already-open check. If `sessionStorage` throws (private mode, blocked cookies) it degrades to NOT opening rather than opening on every page.

**Spotlight arrival (beta auto-open).** The panel opens CENTRED over a dimmed backdrop, then DOCKS to the launcher corner via a FLIP transition (freeze centred position in px, transition left/top to where the stylesheet corner would put it, clear inline styles after). The dock is the point: watching the panel travel teaches the tester where help lives. Dismissal is backdrop click or close; either way a caption ("I'll be here if you need me.") appears beside the launcher, positioned to its LEFT because the docked panel occupies the space above. `positionPanel()` is guarded to a no-op while the spotlight holds the panel centred, or inline anchoring from a dragged launcher would override the centering class. A "Beta" pill renders in the widget header whenever `config.beta` resolves, Intercom-style expectation-setting: it reframes rough edges as "you are testing this".

**Feedback is a BUTTON, never intent detection.** "The fee display is confusing" is an opinion, and explaining the fee display to someone who just called it confusing is the most irritating possible reply. The button sends a fixed opener (`FEEDBACK_OPENER` in `WidgetApp.tsx`, quoted verbatim in the prompt block) so the model never has to classify. The prompt tells it to acknowledge, ask ONLY what they expected to happen, record via `create_support_ticket` with reason `feedback`, and **never promise a reply**: a team cannot answer 200 testers individually. Genuinely ambiguous messages are asked about, never guessed.

Routing feedback through the normal message path is deliberate: the finding keeps the conversation that produced it, which is exactly what a standalone feedback form throws away.

### Pilot insights (Analytics)
`lib/insights.ts` (PURE: types + `computeInsights`) and `lib/insight-data.ts` (the read: `loadInsightWindow`, React `cache()`d, + `buildInsights`). Split like `roles.ts`/`roles-server.ts` because importing the loader pulled `cache()` into every consumer (absent in a test runner). The `cache()` also means `buildGapsReport` and `buildInsights` share ONE DB read on the Analytics page despite being independently callable; `gaps.ts` was moved onto the same loader. `InsightsPanel` renders five sections above `GapsPanel`:
1. **What your documentation did not answer** — the QUESTIONS (paired to the user turn each failed retrieval replied to, walking backwards) where `evidence.retrieval.matched === 0` (`none`) or `topScore < WEAK_MATCH 0.5` (`weak`). `docGapCounts` are TRUE totals (not the 25-capped list), header shows "first 25 of N".
2. **Themes** — `rankTopics` over questions asked, linked by phrase search. NOT a word cloud, deliberately.
3. **Findings by screen** — findings ranked by `evidence.request.pageUrl` (first page in the conversation). Findings with no page are COUNTED (`screensUnknown`), never dropped.
4. **Outcomes** — `conversationOutcome()` counts, no funnel, still no "resolved".
5. **Basis mix** — `ticketSignals` worst-case-per-conversation Verified/From docs/Unverified.
**NO PERCENTAGES** anywhere: `smallSample` (< 30 conversations) makes the panel say "counts only" out loud. Tests in `insights.test.ts`.

Overview's Knowledge base card counts **pages (distinct `source_url`), not chunks**: "49 indexed chunks" was our word for an implementation detail a customer cannot map to anything they gave us. Capped read (`DOC_CHUNK_CAP`), "partial count" when hit.

### Server-owned config keys (`lib/config-guard.ts`)
`updateConfig` is a server action, i.e. a POST endpoint, and its `Partial<ProjectConfig>` argument is erased at runtime. `stripServerOwnedKeys` removes `SERVER_OWNED_CONFIG_KEYS` (`plan`, `publicDemo`) from the incoming partial before the merge. WHY: a pentest (2026-08-11) found any authenticated user with the `settings` capability could call the action directly with `{ plan: "enterprise" }` and self-grant an unlimited, unbilled plan, or `{ publicDemo: true }` to lift their key's caps and origin guard. Both are written ONLY by the Stripe webhook and the admin actions, using the service client directly, so nothing legitimate flows through `updateConfig`. **Add any new billing- or trust-bearing config key to that list.** Tested in `config-guard.test.ts`.

### Origin guard (`lib/origin-guard.ts`)
One shared implementation, used by `/api/chat` and the four previously unguarded public endpoints (`widget/opener`, `widget/protocol-account`, `widget/feedback`, `tickets`). Publishable keys sit in plain HTML on the customer's page, so an unguarded key let anyone drive chain reads, poison the feedback signal, and spam a customer's Slack/Linear from any origin.

**EMPTY MEANS OPEN, and that is deliberate**: a project with no domains set must keep working, or shipping the guard would have taken live widgets down. **Public surfaces bypass it by design** (the shared demo key and `publicDemo` projects exist to be embedded anywhere) and are defended by tighter rate limits plus Turnstile instead.

**`allowedDomains` had no writer and no UI until 2026-08-07**, so it was empty for every project that has ever existed and the guard had never once refused a request. `lib/actions/domains.ts` + `AllowedDomainsForm` on `/dashboard/embed` fix that, and the card sits ABOVE the embed code because the domains decide whether the key you are copying is a key or a liability.

**Turnstile is now MANDATORY on public surfaces** when `TURNSTILE_SECRET_KEY` is set. It previously ran only `if (turnstileToken && SECRET)`, so a scripted caller omitted the field and skipped the bot check entirely: the defence protected exactly the people who were not attacking.

**`/api/widget-config` used its own inline copy of the check** until 2026-08-11, and that copy had the exact same-origin bug the shared guard fixes: the config fetch is same-origin, so it sends no Origin and a Referer of `app.txid.support`, and the inline check read that as the embedding site. The first customer to add a domain would have got "Domain not registered" and a widget that never loaded. Now uses `originAllowed()`, and `widget.js` reports the embedding host as `&h=` on the iframe URL, which `WidgetApp` forwards on the config fetch (verified in a live browser). **The thumbs route had the mirror mistake:** `/api/feedback` (the one the widget calls) had NO guard while a dead `/api/widget/feedback` had it; the guard moved to the live route and the dead one was deleted.

### window.txid host page API + bug capture (2026-08-11/12, Yamata pilot)
`apps/app/public/widget.js` exposes `window.txid = { identify, open, close }`. Calls before `txid-ready` are queued and replayed (`flushHostQueue`); `queuedIdentity` is deliberately kept for re-sends. **Loader messages are authenticated by a per-load NONCE** minted into the iframe URL (`&n=`) and stamped on every message: `window.parent` is shared by every script on the host page, so `e.source === window.parent` alone cannot tell our loader from a co-resident ad tag. The loader's own listener pins `e.origin === BASE && e.source === iframe.contentWindow` at the TOP (hoisting this broke the embed smoke harness, which impersonated the iframe from the top window; the harness now posts from inside the iframe's frame).

`identify({wallet, chainId})` is HOST-ASSERTED identity: validated client-side against the same regexes as /api/chat (a malformed value is IGNORED with a console.warn, never committed — an invalid address used to 400 every message while `hostIdentified` hid the connect UI, bricking the widget); forces `walletSetup "manual"` so `walletMode` stays `manual` and the Actions gate stays closed; shows a read-only pill (no disconnect) unless `branding.hideWallet`. `open({mode})` is gated on `betaControls` (a mode the project does not run is a no-op) and guarded against re-arming a finished report (no duplicate tickets).

**Bug capture is split from feedback.** Feedback records on the first reply. A BUG accumulates answers (`bugReplies`) and files the WHOLE conversation on completion: normally the model's `create_support_ticket` (client-side only — the server never writes tickets from the tool), else safety nets: `BUG_REPLY_CAP` (2), the in-frame close, the loader close (`txid-closing` via `setOpen(false)`), `pagehide` (fetch `keepalive: true`), and any mode-switch away from bug. All idempotent via `findingRecorded`/`awaitingFinding` refs. Tickets carry `wallet_address` (migration `20260811000001`); FindingList renders it labelled "(unverified)".

### Widget disclaimer
`branding.disclaimer`, `DEFAULT_DISCLAIMER` + `resolveDisclaimer()` in `lib/types/config.ts`. **Unset means the DEFAULT, not silence**; empty string is the explicit opt-out. Rendered under the composer in BOTH modes (one and not the other looks deliberate) and appended in `plainBody`, so all six escalation integrations carry it without touching an adapter. All three escalation paths pass it: widget, dashboard, Telegram.

### No financial advice (unconditional)
A policy block inside `buildUniversalRules` in `packages/ai/src/prompt.ts`, so it reaches BOTH modes and therefore the widget, Telegram and the API. Refuses buy/sell/hold/close/sizing, price predictions, good-investment judgements, tax, and legal or jurisdictional eligibility, including the same question reframed as an opinion, hypothetical, or role-play. Then gives the facts, because a refusal alone is bad support.

**It is deliberately not configurable.** A protocol cannot switch off the rule that protects it, and there is no case where a support bot should give investment advice.

WHY IT LIVES IN THE UNIVERSAL RULES: this language previously existed ONLY in the Actions guardrail, appended by the chat route when `actionsCtx` was non-null. `actionsCtx` excludes Aptos and Solana and requires a paid plan with Actions on, so the Decibel perps demo, the surface most likely to be asked "should I close?", had no advice guardrail at all. Never gate a safety rule behind an optional feature.

Conversations that asked for advice are categorised `advice-request` (`CONV_CATEGORIES` in `apps/app/lib/actions/summarize.ts`), labelling what the USER asked for rather than what the assistant answered, so a protocol can show how often it came up and that it was declined.

### Sub accounts
Opt-in via `config.subaccounts.enabled` (Dashboard > Smart Contracts > "Sub accounts"). OFF by default and deliberately so: most protocols keep funds in the wallet, and showing a second address there invents a concept the user does not have. The card reports whether `adapterFor(watchedContracts)` matched, and surfaces `adapter.accountLabel` ("subaccount" for Decibel), so the toggle is never a guess. **Dashboard copy never names the protocol**: it matches only the customer's OWN watched contracts, so it cannot leak another client, but "Decibel detected" still reads like we are talking about somebody else's product. Describe the capability, pass only the label. The WIDGET does name it ("Decibel subaccount"), which is right, since there it is the protocol's own users on the protocol's own site.

**One account per wallet, deliberately** (decided 2026-08-04). `resolveAccountFn` returns a single account (`primary_subaccount`) and the UI says "your sub account". If a protocol ever allows several per wallet, that phrasing becomes a confident lie and the resolver must return a list first.

`apps/app/lib/protocol-account.ts` is the ONLY resolver, shared by the widget's connect-time call (`GET /api/widget/protocol-account`, public in middleware) and the chat route, with a 5 minute in-process cache so the pair costs one view call. **Four states, and `failed` is not `none`:** `ok` / `none` (never deposited, a real answer) / `failed` (never rendered) / `off`. Failures are not cached.

Widget: `IdentityBar` under the header, collapsed to a labelled one-liner, expanding to FULL addresses with copy buttons. Never truncated-only, because lookalike scam addresses match the first and last characters exactly, and the bar says so.

Prompt: `StreamChatParams.protocolAccount` adds a "the user has TWO addresses" section before the wallet block, so the model knows this BEFORE the first question. WHY IT MATTERS: a tester asked why a different address was showing as connected and the bot answered "There is no confusion", then conceded two messages later that there are two. The rules added alongside it (give addresses in full, never tell a user they are not confused, check before contradicting, never blame software you have not read) exist because of that transcript.

### Escalation retry worker
`escalation_deliveries` (migration `20260803000003`) holds escalations that never reached their destination, with the payload needed to redeliver. `GET /api/cron/escalation-retry` drains it: 25 oldest-waiting rows per run, `deliverOne` per row, backoff `1m/5m/30m/2h/6h`, abandoned after five attempts rather than deleted. Scheduled from **`.github/workflows/cron.yml`**, NOT Vercel Cron. **`apps/app/vercel.json` no longer exists and must not come back with comments in it**: Vercel validates that file against a strict schema and rejects unknown properties, including `_comment`, which fails the BUILD rather than warning. A failed build means nothing deploys, so the symptom is unrelated things silently not updating. The routes accept `Bearer $CRON_SECRET`, so GitHub Actions hits the same endpoints. Needs `CRON_SECRET` and `APP_URL` as repository secrets.

**Cadence: once a day at 03:00, both jobs in one run** (changed 2026-08-06). It was `*/10` for the retry worker, which is what that job actually wants: its backoff is `1m/5m/30m/2h/6h`, so on a daily tick five attempts take five days rather than nine hours. Accepted deliberately while there is no live escalation traffic, with `workflow_dispatch` and the per-row Retry now button covering anything genuinely stuck. Restore the frequent schedule when redelivery latency starts to matter.

**A red run at 03:00 is almost always the secret, not the code.** Both routes return a diagnostic body saying WHICH side is wrong: "CRON_SECRET is not set on the server" means Vercel plus a redeploy, "does not match" means the GitHub secret and the Vercel value are different strings. Do not debug the worker until that body says otherwise. **Never run both schedulers**, or every escalation is delivered twice (the app is its own Vercel project, so the schedule lives there, not at the repo root). Authorised ONLY by `Bearer $CRON_SECRET` (the spoofable `x-vercel-cron` presence bypass was removed 2026-08-11); exempt from Clerk in `middleware.ts`. Surfaced on Dashboard > Tickets as "Escalations that did not arrive" (`UndeliveredEscalations`) with a per-row Retry now.

### No narration before tool calls
The Claude tool loop holds text back until a tool call proves it was narration (dropped) or the round ends without one (it was the answer), with a 200-char cap so long answers still stream (`NARRATION_CHARS` in `packages/ai/src/stream.ts`). WHY: the widget already renders a live label per tool call, so model text like "Let me list the available functions" was a second, worse status line, and consecutive rounds concatenated with no paragraph break. The prompt forbids it too, so the model mostly stops producing it. Consequence worth knowing: `anyTextThisTurn` now means text actually reached the user, which is what the never-blank-response fallback should have been keying on all along.

### Telegram bot integration
- One bot per protocol: protocol team creates a bot with @BotFather and pastes the token in Dashboard > Telegram
- `saveTelegramToken` validates via `getMe`, calls `setWebhook` pointing at `/api/telegram/{publishableKey}`, stores token + bot username in config
- Webhook secured: Telegram's `secret_token` set to `projects.secret_key`; route validates `X-Telegram-Bot-Api-Secret-Token` header
- Bot responds to: @mentions, /commands, replies-to-bot in groups; always in private chats
- Full AI pipeline: same system prompt as widget (docs, contracts, language, persona) but no wallet tools
- Conversation history: per-chat context stored in `conversations`/`messages` with session_id `tg-{chatId}`
- Reply format: markdown converted to Telegram HTML (`<b>`, `<i>`, `<code>`, `<pre>`)
- Server action: `lib/actions/telegram.ts`; webhook: `app/api/telegram/[key]/route.ts`

---

### The Case Record (compliance evidence)
The differentiator for institutional buyers, and the part they think they are buying.

**`messages.evidence` (jsonb)** — the conditions each assistant answer was produced under:
- `chain.ledgerVersion` — the ledger version the answer was true as of, so an auditor can REPLAY the exact chain state. Read AFTER the response has streamed, so it costs the user no latency (`apps/app/lib/evidence.ts` `chainStateAt`)
- `pricesAtRead` — the prices a figure rested on. "You were down $312" is unverifiable later without them
- `investigation.toolsUsed` / `.failedLookups` — what ran, and what did not. **Tools set `lookupFailed: true` beside their `note` whenever a read did not complete**, and `mergeToolEvidence` reads that marker (the "lookup failed / could not reach / not read" phrase regex is only a legacy fallback). The rule behind it, learned four times in one week: **a lookup that did not complete must never be represented as a finding.** Empty, zero, false and null are all findings; none may be produced by a failure. Use the `ok / unavailable / unsupported` shape, never `.catch(() => [])` or a `?? "eth"`-style default, on any read path.
- `request` — country + region (Vercel edge headers), coarse device, surface, language
- `model`, `latencyMs`, `answer.sha256`

**PRIVACY, deliberate:** the raw IP is used for rate limiting and never persisted IN THE RECORD (personal data under GDPR; only country granularity is ever needed). **Do not state this as "no IP is ever stored"**: the rate limiter keys on `chat:${ip}` in Upstash for the window duration, and Vercel, Clerk and Turnstile process IPs regardless. An external auditor flagged the unqualified claim on 2026-08-05 as the kind a security reviewer tests first. The defensible phrasing is: no IP is persisted in application records; infrastructure processes them under provider retention policies. Device facts stop at platform + browser family and are never combined into an identifier. Do not "improve" this by adding IP or fingerprinting.

**Evidence extraction** lives in `packages/ai/src/evidence.ts`: the tool loop emits a `tool_evidence` StreamEvent per round, consumed server-side in the chat route and never forwarded to the client. Full tool results are far too large to store; only prices + failures are kept.

**Integrity (migration `20260803000002`)** — enforced in Postgres, not the app:
- `messages` append-only: content, role, evidence, timestamp, conversation_id cannot be rewritten. `feedback` stays writable (the widget thumbs legitimately changes later)
- DELETE on `messages`/`conversations` is REFUSED unless `app.erasure = 'on'` is set for the transaction. GDPR erasure goes through `erase_conversation(id, actor)`, which leaves a tombstone
- `admin_erase_project(id, actor)` is the ONLY way to delete a project (demo cleanup cascades into conversations). `deleteDemo` calls it, falling back to a direct delete pre-migration
- `case_access_log` records view/export/erase. Itself append-only. `project_id` is `on delete set null`, NOT cascade: a tombstone that dies with its project records nothing
- Access logging: `apps/app/lib/case-access.ts`, never allowed to fail a read

**Export** (`/api/conversations/export`) carries ledger version, state-read time, country, model and answer hash, and logs itself as a disclosure.

**Gaps view** (`apps/app/lib/gaps.ts` + `GapsPanel`) on Analytics: thumbs-down, escalated, and negative-sentiment-that-never-escalated (the ones who leave quietly). Splits KNOWLEDGE gaps from DATA gaps using `failedLookups` — different owners, and adding docs will not fix an indexer outage.

### Decibel / Aptos protocol adapters (`packages/aptos/src/protocols.ts`)
`ProtocolAdapter` declares how to get from a wallet to the protocol's own account object and which views describe it. **`humanize()` is not cosmetic**: Move views return fixed-point integers with no units, and the model will otherwise invent a scale and state a confidently wrong price.

**SCALING, verified against live mainnet — get this wrong and every number is wrong:**
- Prices are a flat **1e6** across all markets (BTC mark `63695700000` = $63,695.70)
- **SIZE decimals are PER MARKET** via `market_sz_decimals`, and none of the sampled markets use 6: BTC 8, ETH 8, GOLD 8, TSLA 7, APT 5, MEGA 4, CHIP 3. A flat 1e6 made every size and notional wrong by 10^(szDecimals-6)
- Notional = `entry_px_times_size_sum / (1e6 * 10^szDecimals)`
- USD formatting scales precision to magnitude: 2dp turns a $0.0371 small-cap entry into "$0.04", a different price

**`perMarket`** reads (oracle price, `is_position_liquidatable`, order constraints, funding, stops) run ONLY for markets the trader holds, capped at 5 (constraints at 2). A 29-position book at 8 markets x 11 views is 88 calls for one question, which throttles even with a key. The model is told an absent field means NOT READ, never zero.

**`walletViews`** exist because withdrawal queues key on the OWNER, not the subaccount: reading `get_pending_withdrawals` with the subaccount returns empty and would answer "there isn't one" to someone whose withdrawal is pending.

**429 handling:** `viewFunctionResult` treats 429/408/425 as `unreachable`, NOT `aborted`. `aborted` is read by `resolveProtocolAccountAddress` as "this wallet has no subaccount", so a rate-limited lookup previously told an active trader they had never traded on Decibel. Do not re-bucket all 4xx.

**Not answerable, correctly declined:** historical/realised PnL and tax basis. No view exposes it per account; reconstructing from trade history would be a guess presented as a number.

### Aptos demo page
`/check/aptos` has a "use a live trader wallet" escape hatch backed by `apps/web/app/api/aptos/sample-trader/route.ts`, which walks recent Decibel traders until one holds an open book (cached 5 min). `primary_subaccount` resolves for ANY wallet, so a reviewer connecting a fresh wallet otherwise sees a correct but empty answer.

---

## Scope guard (since 2026-09-01, after a website went live by accident)

**Branch from `origin/master` explicitly, every time:** `git checkout -b x origin/master`.
Never `git checkout -b x` from wherever you happen to be standing.

PR #64 was titled "resolutions: persist every resolution as a queryable row" and
was meant to touch four files. It also carried **thirty `apps/web` files**,
because its branch had been cut from `site/v2` rather than master, and it was
merged on the strength of its title. That put an unfinished website redesign
onto production, where it sat until it was noticed and reverted (#65).

**Tests could not have caught it.** The code was correct and everything passed;
it was simply in the wrong pull request. Only reading the file list catches a
scope error, so `.github/workflows/scope.yml` now makes reading it unavoidable:
a PR touching a sensitive area fails unless it carries the matching label.

| Area | Label | Why it is guarded |
|---|---|---|
| `apps/web/**` | `web` | The marketing site is public the moment it merges |
| `supabase/migrations/**` | `migration` | Migrations need running by hand, and have sat unapplied for weeks before |
| `apps/app/public/widget.js`, `apps/app/app/widget/**` | `widget` | Live customers load this; a bad merge reaches them immediately |

The label is the point: it cannot be added without seeing what the PR actually
touches. Before merging anything, run `gh pr view <n> --json files` and compare
the answer with what you believe you changed.

## Shipping workflow (since 2026-08-12)

**`master` is protected**: required status check `test` (the Tests workflow: vitest + `next lint` + `tsc --noEmit` + embed smoke; it does NOT run a full `next build`, because static page generation needs Clerk keys, so the Vercel Preview deploy is the build gate and a red Preview is real), `enforce_admins` on, no force pushes. Direct pushes are rejected; land changes via PR (`gh pr create`, merge when green) or fast-forward a commit already carrying a green check (the staging promotion path). A persistent **`staging` branch** is the pre-prod surface; it carries `apps/app/public/harness.html` (widget host-API click-through, `/harness.html?key=pk_…`) which must NEVER be merged to master. Migrations run on the staging Supabase first (project pending), production second. Pure content (blog posts) may PR straight to master. The embed smoke (`pnpm --filter @txid/app run smoke:embed`) is part of the local gate for ANY widget.js change: it caught nothing locally on 2026-08-11 only because it was not run.

### Launch-audit hardening (2026-08-12, all shipped)
Four-auditor CTO audit; every finding fixed: `/api/chat` rejects non-string message content + pins roles (content-block arrays bypassed the length cap); `safeEnqueue` + persistence moved to `finally` so a disconnect mid-stream loses neither the transcript nor the `token_usage` row (the model loop deliberately runs to completion); `maxDuration` 300; Telegram runs behind `checkSpendBudget` + `TELEGRAM_LIMITS.perChatPerDay` (300); preview sessions excluded from the conversation quota (migration `20260812000001`) and from both usage displays; quota RPC failure falls back to an explicit count (was fail-open); Groq fallback + `completeChatWithUsage` record real token usage (was zero during Anthropic outages); `/api/check` has a global 600/min bucket; widget SSE parsing buffers across chunk boundaries; quota 429 copy is end-user-neutral; `requireCapability("tickets")` on the legacy ticket actions; `app/dashboard/error.tsx` boundary; origin guards on `actions/rebuild` + `ack`.

## Adding an EVM chain: which wallet path it gets

Three routes, and WHICH ONE a chain takes is the first thing to establish,
because getting it wrong shows up as an empty transaction list rather than an
error. Check the provider's own coverage before writing anything.

| Route | When | What it costs |
|---|---|---|
| **Moralis** | the chain is in Moralis's supported-chains table | a `CHAIN_CONFIGS` entry, nothing else |
| **Blockscout** | no Moralis, but a reachable Blockscout v2 API | `blockscoutApi` + a `BLOCKSCOUT_BASES` line (see Etherlink) |
| **RPC only** | neither | single-tx, revert decode, native balance and gas work; token balances and history are UNAVAILABLE and must throw, never return empty (see Robinhood Chain, HyperEVM) |
| **Archive RPC (nonce walk)** | no free indexer, but the public RPC keeps archive state | `rpcHistory: true` (+ `knownTokens`, `nativeErc20` where relevant): sent history incl. failures, exact count, ~1s per tx (see Arc) |

**Arc (`0x13b2`, Circle's L1, 2026-11-25)** took a fourth route, built for it. Moralis does not
index it, there is no Blockscout API, `explorer.arc.io` sits behind a Cloudflare challenge and
Etherscan V2 lists 5042 as paid-only. But the public RPC keeps archive state, so
`rpc-history.ts` finds a wallet's SENT transactions by searching for the block where its nonce
changed: failures included (a revert still spends the nonce), and the current nonce says
EXACTLY how many exist, so the read knows when it is complete. Cost: about 1 second per
transaction (8-way search; Arc's node rejects batches of 16 archive reads spanning history,
and answers "internal error" when hammered, so batches halve and back off). Capped at
`RPC_HISTORY_MAX` (5) for chat. It cannot see received transfers or smart-account operations.

Arc rules that make generic EVM answers wrong, each verified on mainnet (all in `arc.ts`):
- **USDC is gas, native at 18 decimals; the ERC-20 at `0x3600…` is the SAME money at 6.** Never
  list both (`nativeErc20` excludes it from token balances).
- **Under 20 gwei is silently dropped**, no receipt; **a blocklisted sender is refused before
  execution**. An unknown hash on Arc gets Arc's explanation, and `sender_blocklisted`
  (TXID-1007) only when `isBlacklisted` on the USDC contract ANSWERED true.
- **Revert strings, verbatim:** `Blocked address` (blocklist, maps to TXID-4002) and
  `Zero address not allowed`.
- **Memo (`0x5294…e505`) and Multicall3From (`0x522f…47D0`)** forward calls with the user as
  sender: `routedTargets()` decodes the real target, and transactions carry `targets` so the
  opener and protocol filters match on `targets ?? [to]`.
- **No confirmations**: pending or final. Token balances cover `knownTokens` only and the tool
  says so; an Alchemy key (Arc has Token + Transfers APIs) would make the list complete.

**Etherscan V2 is orthogonal to all three and nearly free.** One
`ETHERSCAN_API_KEY` covers every chain it lists, so ABI fetching, contract
verification and the error glossary need no new credential: add the numeric id
to `ETHERSCAN_CHAIN_IDS` in `blockscout.ts` and it works. Confirm coverage
against `https://api.etherscan.io/v2/chainlist`, which reports a live `status`
per chain (1 = ok). Registered there as of 2026-09-08: Monad 143, HyperEVM 999.

**Monad (`0x8f`, 2026-09-08)** took the Moralis route: its own table lists 0x8f,
so it is an ordinary chain with no fallback. Verified against live mainnet
before shipping: a real failed transaction resolved through
`diagnoseTransaction` to `out_of_gas` with the gas-limit fix, chain named
"Monad", **with no Moralis key present**, which also proves the RPC backstop
stands alone. `nativeSymbol("0x8f")` returns **MON**; before the September audit
removed every `?? "ETH"` this would have told a Monad user to top up ETH on a
chain that has none. `monad.test.ts` pins all of it.

**Unichain (`0x82`), Plasma (`0x2611`) and Mantle (`0x1388`), 2026-09-08.** Three
chains, three different answers to the routing question, and the point of the
group is that the answer was MEASURED rather than assumed each time.

- **Unichain** has a complete Blockscout v2, so it takes the Etherlink route and
  gets the full wallet path. Verified live before shipping: `token-balances`
  returned 20 holdings and `transactions` returned 50 items.
- **Plasma and Mantle are RPC-only.** Token balances and history are UNAVAILABLE
  and throw. The failed-transaction path, which is the product, works: a live
  Plasma failure resolved through `getTransactionByHash` to `state_dependent`
  with the chain named "Plasma" and no new decoder code at all.

> **A scoping pass recorded a Blockscout for Plasma that does not exist**, because
> the probe checked `r.ok` and got HTTP 200 without looking at the body:
> `plasmascan.to` serves an HTML page at `/api/v2/...`, and its own `/api` replies
> "use api.plasmascan.to", which is Etherscan-family and V2-only. Same shape as
> the explorer bug in the section above, committed while investigating it. **A
> 200 is not an answer; read the body.**

**Moralis indexes none of the three**, established from Moralis's own OpenAPI
chain enum (53 entries) rather than its docs prose. The method is trustworthy
because it reproduces what we already know: Monad indexed, HyperEVM and Robinhood
not.

`nativeSymbol` returns **MNT** for Mantle and **XPL** for Plasma. Both are L2s
with their own gas token, so before the September audit removed every `?? "ETH"`
each would have told a user to top up ETH on a chain that has none.

**THE ONE PIECE OF WORK THAT WOULD UPGRADE THREE CHAINS AT ONCE:** Plasma, Mantle
and HyperEVM are all RPC-only AND all listed in Etherscan V2 at status 1. An
Etherscan-based wallet path on `account/*` would give all three token balances and
history. It needs `ETHERSCAN_API_KEY`. Whether that is present in production is
NOT recorded here on purpose: see the Operating reality section, where asserting
it from this file went wrong. Check with `/admin/eval`.

**HyperEVM (`0x3e7`, chain 999, 2026-09-08)** took the RPC-only route. Moralis
does not list it and there is no reachable Blockscout (both obvious hosts 404),
which was written up here as needing a FOURTH wallet path on Etherscan V2's
`account/*` endpoints, and therefore as blocked on a key. **That was wrong, and
the way it was wrong is the useful part:** the RPC-only route already existed,
Robinhood Chain already shipped on it, and the chain was recorded as blocked for
a week because the note describing it was believed over the code.

**The read that made it look blocked was a real bug, on every RPC-only chain.**
`getNativeBalance` threw "No indexer configured" whenever a chain had neither
Moralis nor Blockscout, while `eth_getBalance` is the one balance that needs no
index at all: token holdings must be enumerated and history must be indexed, but
this is a single call every EVM node answers. Robinhood Chain's own
`CHAIN_CONFIGS` comment asserted "native balance, nonce and gas all run on the
RPC and work normally" and had done since the chain shipped. It did not.
**A claim in a comment is not a test**, which is why
`rpc-native-balance.test.ts` now pins the behaviour for both chains.

The same fix gives every Moralis chain the RPC backstop on the native balance
that #68 gave the rest of the read paths: a Moralis outage used to throw here
rather than fall through, so the one chain-agnostic balance was the least
available one.

Verified against live mainnet before shipping: `getNativeBalance` returned
37.340495 HYPE through the public RPC with no indexer and no key,
`getTokenBalances` threw as it must, `nativeSymbol("0x3e7")` returned **HYPE**,
and a real failed transaction resolved through `diagnoseTransaction` with the
chain named "HyperEVM".

> **chainid.network still lists 999 as a legacy "Wanchain Testnet"**, so a
> lookup there will contradict this entry. Etherscan V2's own chainlist reports
> HyperEVM Mainnet and the node answers `eth_chainId` with `0x3e7`. Trust the
> chain.

## packages/shared

`@txid/shared`. Deliberately tiny, and it exists because the chain packages have
no dependencies on each other by design, so a helper every one of them needs had
nowhere else to live.

**`relativeAge` / `relativeAgeFromEpoch`.** Elapsed time is COMPUTED HERE so the
model never subtracts two clocks. Asked at 15:19:06 what their last trade was,
the assistant answered "about 9 minutes ago at 14:09:47 UTC": it compared the
minute fields and dropped the hour, and the two halves of its own sentence
disagreed. #77 fixed that on Aptos and left the rest, so EVM (every live
customer), Sui and Solana still handed over a bare timestamp. Now every
`Transaction`, `SuiTransaction` and `SolanaTransaction` carries `age`.

Rules that are not style: hours are always spelled out beside minutes, because a
dropped hour is the observed failure; a clock-skewed future stamp is LABELLED,
never rendered as a negative age; **`age: null` means the timestamp was not
readable, never "just now"**, and the prompt tells the model to say nothing about
elapsed time rather than fall back to the clock. `relativeAgeFromEpoch` takes the
unit explicitly because Helius gives SECONDS and Sui gives MILLISECONDS, and
guessing renders 1970.

## The live-verification scripts (and why they did not run)

Six scripts gather the evidence this codebase's claims rest on:

    packages/stellar/scripts/census.ts          coverage, measured
    packages/stellar/scripts/harvest-result-codes.ts
    packages/aptos/scripts/failure-census.ts
    packages/sui/scripts/verify-live.ts         real aborts through the real decoder
    packages/hyperliquid/scripts/verify-live.ts
    packages/solana/... (harvesters)

**Every one of them is documented as `npx tsx <path>` and NONE of them could
run**, because `tsx` was never a dependency. Sui's own header says "Run it
before trusting anything in this package", which was impossible. Added as a root
devDependency 2026-09-08.

**Re-measure before quoting a number, because the numbers move.** The Stellar
census on 600 live transactions returned 11.5% failed and 97.1% named-and-
explained, against the 24.7% and 98.8% recorded elsewhere in this file from
earlier windows. Both are real; Stellar's failure rate swings hard by hour
(12.5% to 47.9% across one day). The script exists so a claim can be re-checked
rather than inherited.

## Engineering rules (from the September 2026 audits)

Four production bugs in one week were one bug: **something we failed to learn
was reported as something we had learned.** An indexer outage became "your
transaction never happened" (#68). A decimal chain id became Ethereum (#69). A
failed approvals read became "you have no approvals" (#71). An unreachable RPC
became "dropped, nothing moved, submit it again" on the API (#72), which is an
instruction to execute a transaction twice. The paths written for security
review (sanctions, token safety, wallet diagnosis, all of `packages/aptos`) had
already refused to guess; the paths written for convenience guessed whenever a
provider went quiet. These rules make the refusal the default.

**1. Absence is not a finding.** A lookup that did not complete must never be
represented as a result. Empty, zero, false and null are all findings; none may
be produced by a failure. Use the `ok / unavailable / unsupported` shape (see
`getWalletApprovals`), never `.catch(() => [])` or `.catch(() => null)` on a
read path, and never a chain default such as `?? "eth"` or `?? "0x1"`.

> **Aptos had this hole for another five days** and it is worth knowing how it
> hid. `aptosGet` collapses a clean 404, a 500, a timeout and an unparseable
> body into one `null`, so `getAptosTransactionByHash` looked correct at every
> call site while meaning two different things. `aptosRead` (`fullnode.ts`) is
> the tri-state; `AptosLookupUnavailableError` (`errors.ts`) is what a caller
> now has to catch. **The lesson is that a helper returning `T | null` is where
> this bug class lives**, because the conflation happens one layer below the
> code you are reading. `aptosGet` itself is unchanged and still fine for
> optional fields; anything whose answer reaches a user goes through
> `aptosRead`. Fixed on 2026-09-07 in three callers (the agent fan-out, which
> listed "aptos" among CHECKED chains during an outage; the version
> short-circuit, which set `status: "not_found"` and hedged only in prose; and
> `gather.ts`, whose `notFound` gives the user a list of causes for a
> transaction we never actually looked for). **A partial read is the same bug
> quieter:** `hydrateVersions` dropped versions the fullnode could not answer
> for, so ten in became seven out with nothing saying so. It now returns
> `{ transactions, unread }`, `diagnoseAptosWallet` reports
> `recentFailureCount: null` rather than a count from a short list, and the
> session opener stays silent instead of leading with a claim about somebody's
> own past. Tests: `outage-is-not-absence`, `aptos-outage`.

> **The explorer layer had the same hole and it was wrong on EVERY call, not
> only during an outage.** `explorerQuery` returns `ExplorerResponse | null`,
> and Etherscan reports both a genuine miss and an error as a `status` that is
> not `"1"`, so the two arrived identically. Two readers turned that into
> findings: `getUpgradeHistory` returned `[]` and its tool arm reported
> `count: 0`, and `getContractEvents` returned `[]` and its tool arm reported
> `count: 0, checked: true`, an explicit claim that we had looked. So "has this
> contract been upgraded?" and "has it ever been paused?" both answered no,
> for every contract on mainnet, because the key is unset. Both are questions
> asked by somebody who thinks the code changed underneath them, and an
> all-clear is the answer that stops them looking. `explorerRead`
> (`blockscout.ts`) is the tri-state: `ok` / `empty` / `unavailable`, splitting
> them on Etherscan's own message text, and a definite `empty` from EITHER
> explorer counts as an answer. `explorerQuery` is unchanged and still fine for
> optional fields; anything whose answer reaches a user goes through
> `explorerRead`. **The lesson is the one `aptosGet` already taught: a helper
> returning `T | null` is where this bug class lives**, because the conflation
> happens one layer below the code you are reading. Test:
> `upgrade-history.test.ts`.
>
> **A second bug rode along, found only because the fix made the data visible.**
> `Upgraded(address)` hashes to the SAME topic0 whether or not its parameter is
> indexed, so the address may sit in `topics[1]` or in `data` and the topic
> cannot tell you which. Reading `topics[1]` alone produced the literal string
> `"0x"` as the new implementation, which is not an address and reads like a
> burn address. Observed live on USDC on Base. `upgradedImplementation()` reads
> either, and returns **null** rather than a malformed address when neither
> carries one: the upgrade still happened, we just cannot name what it pointed
> at.

**2. Three outcomes per read, not two.** Found, absent, or *could not be asked*.
`getTransactionByHash` throws `LookupUnavailableError` (`errors.ts`) when
neither the indexer nor the RPC answered, on both the Moralis and the Blockscout
paths; fan-outs report those chains as `unreachableChains`, separately from
`checkedChains`, because "checked" means a node answered. A JSON-RPC `error`
object is a node declining to answer, not answering.

**3. Every failed read carries `lookupFailed: true`** beside its `note`.
`mergeToolEvidence` reads the marker into `investigation.failedLookups`; the
"lookup failed / could not reach / not read" phrase regex is a legacy fallback
only. The case record's "what did not run" must not depend on phrasing.

> **The Aptos tools broke both halves of this and it took until 2026-09-07 to
> see.** The regex only ever inspects a key literally called `note`, and those
> tools report a failure under `error`, or under a scoped name like
> `holdingsNote` when only part of a result is missing. Neither set the marker.
> So sixteen failed reads were invisible to `failedLookups`, to the
> `read_failed` ticket signal and to the export an auditor reads, while the
> MODEL was correctly told not to treat them as answers: the user got an honest
> reply and the record of it was wrong. Second bug in the same place: when the
> marker was set and the sibling key was not `note`, the recorded text was the
> literal string "lookup failed", so the record said a lookup failed without
> saying which. `failureText()` in `evidence.ts` now reads `note`, then `error`,
> then any `somethingNote`. **When you add a tool result that reports a failure,
> set the marker; do not rely on how you phrased the sentence.** Test:
> `failed-reads-recorded`.

> **The same hole was still open in `get_token_info`, found 2026-09-08 by
> giving `packages/ai` its first tests.** The Aptos arm reported an unreachable
> indexer under `error` with perfect prose and no marker, and because the legacy
> phrase fallback only ever inspects a key literally called `note`, the failure
> reached the model correctly and the case record **not at all**:
> `failedLookups` came back `[]`. The Stellar balance arm had the quieter
> version, a PARTIAL failure where the balance read succeeded and the reserve
> did not compute, which matters because "spendable" is the claim a user acts
> on; it now sets the marker only when the reserve is missing, so a whole
> successful balance is never filed as a failed lookup.
>
> **`packages/ai` had ZERO tests until then**: 4,327 lines building every prompt
> and executing all 27 tool arms, the code that decides what a user is actually
> told. The unrun-tests guard did not catch it, because that guard only fires on
> a package with test FILES and no script; a package with no tests at all was
> invisible. `test-scripts-registered.test.ts` now also names the packages that
> must have tests at all.
>
> `evidence.test.ts` tests the record in BOTH directions, which is the part
> worth copying. A failure carried under `error` or a scoped `somethingNote`
> must be recorded; a genuine finding must NOT be. Several real finding notes
> contain the phrase "failed lookup" while explicitly negating it ("That is an
> answer, not a failed lookup"), and **a first attempt at a broad phrase-matching
> guard produced thirteen hits, eleven of them correct code.** A guard that
> cannot tell an assertion from its negation gets switched off, which is worse
> than not having one, so the source check that shipped is narrow: it flags only
> a failure carried under a key the legacy fallback cannot see.

**4. Chain-authored text is sanitised before the model sees it.** Token names
and symbols, revert strings and 4byte signatures pass through
`sanitizeChainText` (links, invisible and bidi characters, length). The prompt's
"on-chain data is untrusted" is a mitigation; this is the control.

**5. A replay that succeeds is a finding.** The decoder replays at the block
*before* the transaction's and distinguishes a clean result (`state_dependent`:
the failure depended on state that changed within the block, the commonest DEX
failure) from a revert with no data (`unknown_revert`) and from a node that
refused (`replayUnavailable`). Do not collapse these; they are opposite facts.

**6. Custody unknown means status `indeterminate`.** Never `failed`. A
registry code's `custody` and `retryable` become a button on an integrator's
screen (the spec says so); a claim about money needs the evidence to support it.

**7. Prove it fails first.** A fix PR shows its new test failing on the old
code: check the pre-fix sources out of the merge point (or stash them), keep
the tests, run, restore. Say so in the PR. A test that cannot fail has been
shipped here twice. Note for zsh: `$VAR` does not word-split, so list paths
inline rather than in a variable, or the stash silently does nothing.

**8. Copy `tests.yml` for any new workflow.** `pnpm/action-setup@v4` must not
be given a `version`; `package.json` pins pnpm via `packageManager` and the
action refuses both. `live-check.yml` never ran until this was found by
dispatching it by hand. Dispatch a workflow by hand before trusting its schedule.

**9. Stacked or overlapping fixes go on an integration branch** cut from
`origin/master` with the open PRs merged in, so new work cannot conflict with
them; one PR at the end, and it shrinks as the earlier ones merge.

## Identifier collisions (why routing is never done on shape)

`packages/ai/src/identifier-collisions.test.ts` pins the facts that force every
routing decision in `tools.ts`, because they were asserted in comments across
six packages and enforced nowhere. To anyone reading one arm in isolation, the
"which chain is in play" gating looks like needless complexity and the obvious
simplification is to route on the shape of the identifier.

**Routing on shape means looking a transaction up on the WRONG CHAIN, which
returns not found.** That is a confident wrong answer about somebody's money.

| collision | consequence |
|---|---|
| A NEAR transaction hash IS a Sui digest (both 32 bytes of base58, 43 to 44 chars) | the NEAR arm sits before the Sui arm and is gated on NEAR being in play |
| A Solana signature is base58 too, but 64 bytes | LENGTH is the one discriminator that genuinely works |
| A Stellar hash is an EVM hash with its `0x` removed | the Stellar arm carries `&& !looksEvm` |
| Aptos and Sui addresses are the same shape, and an EVM address is valid Aptos shape | the paste box resolves the chain from the PROJECT, never the string |
| An EVM address is a structurally VALID NEAR account name (`0x` + hex is lowercase alphanumeric) | `isNearAccount` stays true to the spec; `looksLikeForeignAddress` answers "did the user paste the wrong thing" separately |

**Stellar is the only checksummed identifier we take.** Every other chain accepts
a one-character typo as a well-formed address and reports back about an account
that was never the user's; a strkey carries a CRC16, so the mistake is caught at
the box.

## Reviewing this codebase: the seven lenses

Each role audits a different contract. Run them as a checklist; the findings do
not overlap.

| Lens | The question | Where to look |
|---|---|---|
| Integrator | What does each API field make a UI *do*? | `registry.ts` custody/retryable/action per code; the spec's "draw a Retry button" |
| Adversary | Which trust boundary is a prompt instruction rather than a mechanism? | on-chain text into tool results; client-asserted `walletMode`; `allowedDomains` empty-means-open |
| Regulator | Can the export reconstruct what was said, under what conditions? | `/api/conversations/export` columns vs `messages.evidence` |
| Frightened user | Does the wording make them do the right thing? | `/admin/eval`; the prompt bullets for `not_found`, `lookup_failed`, `networkResponsive: false` |
| Operator | Does the feature work in the support lead's hands on a bad day? | ticket suppression during a notice; retry cadence; what the Console can see |
| On-call | What fails silently? | `logger.ts` sinks; `/api/health`; workflow notification steps |
| Inheritor | Which invariant lives in one comment or in four places? | `pending-cause-sync.test.ts`; the add-a-chain checklist; this file vs the code |

## Operating reality (verify, do not assume)

- **`ETHERSCAN_API_KEY`: DO NOT ASSERT ITS PRODUCTION STATE FROM THIS FILE.**
  It was recorded here as unset in production, that claim was repeated and
  sharpened across several sessions, and on 2026-09-09 Vercel reported the
  variable already existed for preview and production. Nobody had checked; the
  note had simply outlived whatever made it true. That is the exact trap this
  file warns about elsewhere, a recorded blocker surviving its cause, and it
  cost a real piece of work being described as blocked.

  **The way to settle it is `/admin/eval`**, which exercises the key directly:
  `abi_fetch (USDC)` expects an ABI over 100 characters and
  `deployment (USDC has deployer)` expects a 42-character address. Both fail
  with "no ABI returned" and `deployer=undefined` when the key is missing or
  rejected. Run it rather than reading a claim.

  What remains true regardless, and is why the tri-state below matters:
  Etherscan V2 answers an unkeyed request with
  **HTTP 200** and `{status:"0", message:"NOTOK", result:"Missing/Invalid API
  Key"}`, which the old `explorerQuery` could not tell from `{status:"0",
  message:"No records found"}`. Ethereum has no Blockscout fallback in
  `BLOCKSCOUT_BASES`, so every log query on mainnet returned null and every
  caller read that as an empty result. Measured 2026-09-08: `getUpgradeHistory`
  on USDC, a proxy upgraded several times, returned `[]`, and the tool reported
  "never upgraded". Fixed by `explorerRead` (below), so the failure is now
  honest, but the key still needs setting for these lookups to WORK at all.
- **`RPC_URLS` is empty in production**, so every EVM chain reads through a free
  public endpoint with no SLA (`bsc-dataseed`, `publicnode`). Since #68 the RPC
  is the backstop for every indexer failure, which makes it load-bearing. Set at
  least BNB Chain to a keyed provider.
- **The Alchemy app "Howard's First App" is vestr's, not TxID's.** Its failures
  are vestr's Arbitrum `eth_getLogs` walker hitting a free-tier block-range cap.
- **`resolutions` has no `chain_state_at` column.** The API response carries it;
  the stored row carries it as a `parameter` evidence item. A column is a
  migration Howard runs.
- **`/admin/eval` has never been run.** Check 8 would have caught #71.
- **`live-check.yml`** runs daily at 06:00 UTC and by `workflow_dispatch`. Run it
  by hand before any demo. It posts to Slack only if `SLACK_WEBHOOK_URL` is set.
- **Secrets that change what you can see:** `SLACK_WEBHOOK_URL` (repo),
  `SENTRY_DSN` (Vercel; the logger is `console.error` without it),
  `APTOS_API_KEY` (rate limits).
- **`next build` lints test files.** An `as any` in a test fails the Vercel
  Preview deploy while every unit test passes. The required check runs
  `next lint` and `tsc --noEmit` since 2026-09-03 so this is caught first.
- **Yamata's integration sends `chainId: "0x38"`** (hex), which is why #69
  never affected them. Their `allowedDomains` should be confirmed set.

## Plans / billing

Plans: `free | starter | pro | enterprise | custom | demo`

| Plan | Chains | Conversations/mo |
|---|---|---|
| free | 1 | 150 |
| starter (legacy) | 1 | 200 |
| pro | 1 | 2500 |
| enterprise | unlimited | unlimited |
| custom | unlimited | unlimited |
| demo | unlimited | unlimited (hand-provisioned early users; set in /admin) |

Public plans are Free + Custom. Plan is stored in `projects.config.plan`. Stripe columns live on `organisations` (migrated in `20260701000001_stripe_admin.sql`). Rate/usage limits are centralised in `apps/app/lib/limits.ts` (`CHAT_LIMITS`: 20 req/window/IP, 10 messages/session, 5 for the demo key; `PLAN_DAILY_CONV_LIMITS`).

### Stripe billing flow
- `lib/stripe.ts` — lazy client, `isStripeConfigured()`, `planFromSubStatus()` (active/trialing/past_due → pro; terminal → free)
- `lib/actions/billing.ts` — `createCheckoutSession()` (ensures a Stripe customer on the org), `createPortalSession()`
- `app/api/stripe/webhook/route.ts` — verifies signature, reconciles `checkout.session.completed` + subscription created/updated/deleted into `organisations` (sub id/status) and `projects.config.plan`. **The webhook is the only writer of the paid plan** — never granted client-side.
- Upgrade page + Account page show live Stripe buttons when configured, else the email fallback.
- Public webhook route is exempted in `middleware.ts` (alongside `/api/telegram`, `/api/tickets`, `/api/feedback` — all self-authenticating).
- Setup needed in Stripe dashboard: create the Pro product/price, add the webhook endpoint (`/api/stripe/webhook`) subscribed to `checkout.session.completed` + `customer.subscription.*`, then set the three `STRIPE_*` env vars.

---

## TypeScript notes

- Base config: `tsconfig.base.json` at repo root, extended by all packages/apps
- `exactOptionalPropertyTypes: true` — use conditional spreads for optional fields
- `packages/ai` and `packages/blockchain` have their own `tsconfig.json` extending the base
- Run type checks: `cd packages/blockchain && npx tsc --noEmit` (same for packages/ai, apps/app)

---

## Coding conventions

- Server actions: always use `resolveProjectWithOwnership` before any DB read/write
- Config mutations: read full config → spread change → write back → `revalidatePath`
- No comments in code unless the WHY is non-obvious
- Client components: `"use client"` at top, `useTransition` for server action calls, `toast` for feedback
- Icons: `lucide-react`
- Toasts: `sonner`
- No em dashes in user-facing strings — use colons, commas, or periods
