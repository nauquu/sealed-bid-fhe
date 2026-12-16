# 3-minute pitch video script — SealedBid FHE

Format: screen recording + narration (no face required). Record at 1080p,
demo wallet pre-funded with tBNB, sandbox auction open in the demo UI,
BscScan testnet tab ready.

## 0:00–0:30 — Problem
Narration: "On-chain auctions are public by default. Every bid is visible, so
bidders get front-run, sniped and profiled. Commit–reveal helps only until
the reveal — then every losing bid becomes public forever. Sealed-bid
auctions need bids that stay sealed."
Visual: a public auction page / BscScan tx with plaintext amounts, then title card.

## 0:30–1:45 — Live demo
1. (0:30) Open demo, connect wallet on BSC testnet. Point at the judge
   sandbox: "Three real encrypted bids are already on-chain."
2. (0:45) Click a seeded bid tx on BscScan: "BscScan shows a ciphertext
   handle — no amount, anywhere."
3. (0:55) Faucet mUSDT, shield into cmUSDT: "Escrow is confidential too, so
   the deposit doesn't leak the bid size."
4. (1:10) Place an encrypted bid (e.g. 300): show UI states — encrypting +
   ZK proof in browser → on-chain → confirmed.
5. (1:25) End auction → Reveal: "Only the winner, winning bid and second
   price are decrypted, with KMS signatures verified on-chain. This is a
   Vickrey auction: winner pays the second price."
6. (1:38) Settle: "Losers refunded, winner refunded the difference, seller
   paid — all confidential transfers."

## 1:45–2:30 — Architecture
Visual: architecture diagram from README.
Narration: "Bids are euint64 ciphertexts. The contract maintains highest and
second-highest incrementally with branchless FHE select — O(1) per bid, no
loops, no reverts on encrypted conditions. Escrow sits in an ERC-7984-style
confidential token. A designated auditor can be granted selective disclosure
after finalization, for regulated confidential finance."

## 2:30–3:00 — Mainnet readiness + close
Narration: "This runs today on BSC testnet with the Zama Protocol, which
launched on BNB Chain this month, mainnet planned 2027. The same contracts
deploy unchanged when it lands — swap mock USDT for a real confidential
stablecoin wrapper. Sealed bids, confidential escrow, second-price fairness.
Try the sandbox — link below."
Visual: demo URL + repo URL on screen, hold 3 seconds.
