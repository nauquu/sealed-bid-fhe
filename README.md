<p align="center"><img src="docs/logo.png" alt="SealedBid FHE logo" width="160" /></p>

# SealedBid FHE — Vickrey auction with encrypted bids & confidential escrow on BNB Chain

**BNB Privacy Hackathon · Zama track** · BNB Smart Chain testnet (chain 97) · Zama Protocol (fhEVM)

**Live demo:** https://nauquu.github.io/sealed-bid-fhe/

## 30-second pitch

Public on-chain auctions are an MEV playground: every bid is visible in the
mempool and on the explorer, so bidders get front-run, sniped and profiled —
and commit–reveal only delays the leak until every losing bid becomes public
forever. **SealedBid FHE** runs a Vickrey (second-price) sealed-bid auction
where bids are FHE-encrypted in the bidder's browser, escrow moves as
confidential tokens, and the contract compares ciphertexts homomorphically
on-chain. Nobody sees any bid — not other bidders, not the seller, not
BscScan — until settlement reveals only the winner, the winning bid and the
second price. Losing bids stay encrypted forever.

```mermaid
flowchart LR
    U[User] --> S[Shield USDT<br/>mUSDT → cmUSDT]
    S --> E[Encrypt Bid<br/>FHE in browser]
    E --> C[On-chain Comparison<br/>FHE.gt / FHE.select<br/>highest + second-highest]
    C --> R[Reveal / Settle<br/>winner + second price only<br/>confidential refunds]
```

**Ciphertext evidence on BscScan testnet** — see for yourself that bid
amounts are not readable on-chain:

- [Judge sandbox auction](https://testnet.bscscan.com/address/0x82314D174A1B09D1503434dE0CF0933a695F9568) — 3 seeded encrypted bids
- [AuctionFactory](https://testnet.bscscan.com/address/0x6808923f7381507cbacb321afac0a1c4b738eace)
- [ConfidentialUSDT (cmUSDT)](https://testnet.bscscan.com/address/0xe1591c2281ab56603a1794885be4790819cbfd13)

> Nobody sees your bid. Not other bidders, not the seller, not BscScan.

Public on-chain auctions leak every bid, so bidders get front-run, sniped and
profiled. Commit–reveal hides bids only until the reveal, when every losing
bid becomes public forever. This project runs a **Vickrey (second-price)
sealed-bid auction** where bids are FHE ciphertexts from submission to
settlement:

- **Encrypted bids** — bid amounts are `euint64` handles; the contract compares
  them homomorphically (`FHE.gt` / `FHE.select`) without ever decrypting.
- **Confidential escrow** — bids are escrowed in **cmUSDT**, an ERC-7984-style
  confidential token (encrypted balances and transfer amounts). The deposit
  itself does not leak the bid size on BscScan, which a public escrow would.
- **Vickrey pricing, O(1) per bid** — highest and second-highest bids are
  maintained incrementally with branchless `FHE.select` logic. No loops over
  bids, no reverts on encrypted conditions. Winner pays the second price.
- **Minimal disclosure** — at the end, only the winning bid, the second price
  and the winner address are made publicly decryptable. Losing bids stay
  encrypted forever.
- **Confidential settlement** — losers are refunded in full, the winner is
  refunded the difference, the seller is paid the second price — all as
  confidential transfers.
- **Auditor selective disclosure** — a designated auditor can be granted ACL
  read access to the full session after finalization, for regulated
  confidential-finance use cases.

## Judge sandbox (under 2 minutes)

The demo frontend lists a pre-seeded sandbox auction with **3 real encrypted
bids already on BSC testnet** (BscScan links shown in the UI; amounts are
ciphertext). Connect a wallet, shield mock USDT, place one encrypted bid,
then end → reveal → settle to see the full lifecycle. You do not need to
create multiple wallets. The UI shows the sandbox expiry date; if the seeded
sandbox has expired or already settled, hit the prominent
**“Create New Auction”** button to spin up a fresh sandbox auction in one
click and run the same flow on it.

## Architecture

```
Bidder browser --encrypt bid (TFHE + ZK proof, Zama SDK)--> SealedBidAuction.bid()
                                                              | confidentialTransferFrom
MockUSDT --wrap--> ConfidentialUSDT (cmUSDT, ERC-7984-style) -+ escrow (encrypted)
                                                              |
        FHE.gt / FHE.select maintain highest + second-highest (O(1), branchless)
                                                              |
endAuction() -- makePubliclyDecryptable(winner, winningBid, secondPrice)
                                                              |
Relayer/KMS public decryption --> reveal*() verifies KMS signatures on-chain
                                                              |
settle() -- confidential refunds to losers + winner difference, second price to seller
grantAuditorAccess() -- ACL allow(auditor) on all bid/result handles (seller, post-end)
```

Contracts:

| Contract | Purpose |
|---|---|
| `contracts/SealedBidAuction.sol` | Vickrey auction + `AuctionFactory` |
| `contracts/ConfidentialUSDT.sol` | ERC-7984-style confidential wrapper (encrypted balances/transfers, operators) |
| `contracts/MockUSDT.sol` | Plain BEP-20-style test token with faucet (whole units) |

Why a hand-rolled ERC-7984-style token? The published
OpenZeppelin confidential-contracts release pins fhevm-solidity 0.11.1,
which predates the BSC testnet deployment. This implementation targets
fhevm-solidity 0.14.9 (`ZamaBscConfig`, chain 97) with the same interface
naming (`confidentialTransfer`, `confidentialBalanceOf`, `setOperator`).

### Zama Protocol on BSC testnet (verified 2026-12-16)

Zama launched on BSC testnet on 15 Dec 2026. Verified from the official SDK
preset (Zama SDK `bscTestnet`) and fhevm-solidity `ZamaConfig`:

| Item | Value |
|---|---|
| Chain ID | 97 |
| RPC | `https://bsc-testnet.bnbchain.org` |
| ACL | `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36` |
| Coprocessor (FHEVMExecutor) | `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08` |
| KMSVerifier | `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB` |
| Relayer | `https://relayer.testnet.zama.org` (no API key on testnet) |
| Gateway chain ID | 10901 |

Host contracts were confirmed to have code on-chain via `eth_getCode`.

## Deployment (BSC testnet, 2026-12-16)

Deployed and seeded with 3 real encrypted bids. Full record in
`deployment.json`; explorer: https://testnet.bscscan.com

| Contract | Address |
|---|---|
| MockUSDT | [`0xc49ecae854d2781359596410197d7f12158805ec`](https://testnet.bscscan.com/address/0xc49ecae854d2781359596410197d7f12158805ec) |
| ConfidentialUSDT (cmUSDT) | [`0xe1591c2281ab56603a1794885be4790819cbfd13`](https://testnet.bscscan.com/address/0xe1591c2281ab56603a1794885be4790819cbfd13) |
| AuctionFactory | [`0x6808923f7381507cbacb321afac0a1c4b738eace`](https://testnet.bscscan.com/address/0x6808923f7381507cbacb321afac0a1c4b738eace) |
| Sandbox auction | [`0x82314D174A1B09D1503434dE0CF0933a695F9568`](https://testnet.bscscan.com/address/0x82314D174A1B09D1503434dE0CF0933a695F9568) |

Seed bid transactions (amounts are ciphertext on-chain):
[bid 1](https://testnet.bscscan.com/tx/0x9da43741df3253c5da46762111f8868439e2f72d7aad5bb50ead4db52c878d5a) ·
[bid 2](https://testnet.bscscan.com/tx/0xc866dd366a39f9822b7c9c5ce108483e586c32d1889cc1f4b1faa38c03189ef9) ·
[bid 3](https://testnet.bscscan.com/tx/0xbb0c03a6de0388c077953d4442ae96dfe6cb9153f3b22f80e8b188cc3ec098b7)

## Run it

```bash
npm install
npm test                 # Hardhat FHE mock tests (6 passing)
npm run compile

# Deploy to BSC testnet (needs a throwaway key funded with tBNB)
DEPLOYER_PRIVATE_KEY=0x... npm run deploy:bsc

# Frontend demo
npm --prefix frontend install
npm run frontend:dev     # or frontend:build for a static site
```

Tests cover: Vickrey winner/second-price/refunds, tie handling, reserve
miss to full refunds, insufficient confidential balance escrowing 0,
auditor selective disclosure, and double-bid / bid-after-end rejection.

## Honest limitations

- **Testnet + mock tokens only.** No real funds; `MockUSDT` has a public faucet.
- **Wrap amount is public** (shield step), as with any confidential-token
  wrapper; everything after wrapping is encrypted. Bidders should shield a
  round amount larger than their bid.
- **One bid per address**, whole-unit amounts (`euint64`), no partial fills.
- **Settlement loops over bidders once** (demo scale). The per-bid path is
  O(1); production would page settlement or use pull-based refunds.
- **No unwrap** back to plain mUSDT in this demo; cmUSDT balances persist.
- The seller can end the auction early; anyone can end it after the deadline.
- FHE operations are asynchronous off-chain (coprocessor/KMS); the UI shows
  encrypting, on-chain, and waiting-for-KMS states.

## Docs

- `docs/x-thread.md` — draft X thread introducing the project
- `docs/video-script.md` — 3-minute pitch video script
