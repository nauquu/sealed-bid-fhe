# X thread draft — SealedBid FHE (do not publish yet; fill links after deploy)

**Post 1 (hook + demo clip)**
On-chain auctions leak every bid. Front-running, sniping, profiling — by design.
We built a Vickrey sealed-bid auction on BNB Chain where bids are FHE ciphertexts from submission to settlement. Nobody sees your bid. Not even BscScan. 🔒
[attach 20–30s demo clip: place bid → BscScan shows ciphertext]

**Post 2 (on-chain proof)**
Live on BSC testnet with the Zama Protocol (fhEVM, launched on BSC 15 Dec).
3 seeded encrypted bids already on-chain — check them yourself, amounts are ciphertext handles:
[link sandbox auction on testnet.bscscan.com]
[link demo]

**Post 3 (FHE vs commit–reveal)**
Commit–reveal only hides bids until the reveal — then every losing bid is public forever.
With FHE, the contract compares encrypted bids homomorphically and maintains highest + second-highest in O(1) per bid. Only the winner, winning bid and second price are ever decrypted. Losers stay encrypted. Forever.

**Post 4 (confidential escrow + compliance)**
Escrow is confidential too: bids are held in cmUSDT (ERC-7984-style), so the deposit doesn't leak bid size. Refunds and the seller payment settle as confidential transfers.
And for regulated finance: a designated auditor can be granted selective disclosure after finalization.

**Post 5 (CTA)**
Try the judge sandbox: one wallet, one encrypted bid, finalize in under 2 minutes.
Demo: [link]
Code: https://github.com/nauquu/sealed-bid-fhe
Built for the BNB Privacy Hackathon, Zama track. Testnet only, mock tokens.
