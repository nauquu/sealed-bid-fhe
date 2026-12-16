# SealedBid FHE: A Vickrey Auction Where Nobody Sees Your Bid

**BNB Privacy Hackathon · Zama track · BNB Smart Chain testnet (chain 97) · Zama Protocol**

Demo: https://nauquu.github.io/sealed-bid-fhe/
Code: https://github.com/nauquu/sealed-bid-fhe

## The problem: public auctions leak everything

An on-chain auction is transparent by default, and that transparency is
exactly what breaks it. Every bid is public the moment it lands, so
bidders get front-run, sniped at the last second, and profiled over time:
competitors learn your valuation, your budget, and your strategy, forever,
from a block explorer.

The usual fix, commit–reveal, only postpones the leak. Bids are hidden
during the commit phase, but at reveal every losing bid becomes public
permanently. For a one-off NFT drop that may be acceptable. For
procurement, treasury sales, ad auctions, or any repeated market where
participants bid against each other again next week, revealing everyone's
losing valuations is a real economic cost.

SealedBid FHE takes a different approach: bids are encrypted with Fully
Homomorphic Encryption (FHE) from submission to settlement, and the
contract computes the result directly on ciphertext. Nobody sees your
bid — not other bidders, not the seller, not BscScan.

## How it works

The auction is a **Vickrey (second-price) sealed-bid auction**: the
highest bidder wins but pays the second-highest price. That pricing rule
rewards honest bidding, and it is also a good stress test for encrypted
computation, because the contract must track not just the maximum bid but
the runner-up too — without ever decrypting either.

1. **Shield.** The bidder wraps mock USDT into **cmUSDT**, an
   ERC-7984-style confidential token with encrypted balances and transfer
   amounts. This matters: if escrow were a public token, the deposit
   amount itself would leak the bid size on BscScan, no matter how well
   the bid was encrypted.
2. **Bid.** In the browser, the bid amount is encrypted with the Zama SDK
   (TFHE ciphertext plus a ZK proof of correct encryption) and submitted
   as an `euint64` handle. The contract escrows the bid via a confidential
   transfer, so neither the bid nor the escrowed amount is readable
   on-chain.
3. **Compare, encrypted.** Each new bid is compared homomorphically
   against the current highest and second-highest bids using `FHE.gt` and
   branchless `FHE.select` logic. The running top two are maintained
   incrementally in **O(1) per bid** — no loop over past bids, and no
   reverts on encrypted conditions, which FHE contracts cannot branch on
   anyway.
4. **End and reveal.** When the auction ends, only three values are made
   publicly decryptable: the winner, the winning bid, and the second
   price. The relayer/KMS performs public decryption, and the reveal
   functions verify the KMS signatures on-chain before accepting the
   plaintext. That is the entire disclosure. Losing bids are never
   decrypted — not at reveal, not ever.
5. **Settle confidentially.** Losers are refunded in full, the winner is
   refunded the difference between their bid and the second price, and
   the seller is paid the second price — all as confidential cmUSDT
   transfers, so settlement amounts stay encrypted too.
6. **Auditor selective disclosure.** Privacy should not mean
   unaccountability. After finalization, the seller can grant a
   designated auditor ACL read access to the full session — every bid and
   result handle — for regulated confidential-finance use cases where an
   auditor must be able to verify the auction was run fairly, without
   making bids public to everyone else.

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

Three contracts implement the system: `SealedBidAuction` (with an
`AuctionFactory`), `ConfidentialUSDT`, and `MockUSDT`, a plain test token
with a faucet. The confidential token is hand-rolled ERC-7984-style —
same interface naming (`confidentialTransfer`, `confidentialBalanceOf`,
`setOperator`) — because the published OpenZeppelin confidential-contracts
release pins fhevm-solidity 0.11.1, which predates the BSC testnet
deployment. This implementation targets fhevm-solidity 0.14.9 with
`ZamaBscConfig` on chain 97.

## Deployed contracts (BSC testnet, chain 97)

| Contract | Address |
|---|---|
| AuctionFactory | [0x6808923f7381507cbacb321afac0a1c4b738eace](https://testnet.bscscan.com/address/0x6808923f7381507cbacb321afac0a1c4b738eace) |
| ConfidentialUSDT (cmUSDT) | [0xe1591c2281ab56603a1794885be4790819cbfd13](https://testnet.bscscan.com/address/0xe1591c2281ab56603a1794885be4790819cbfd13) |
| MockUSDT | [0xc49ecae854d2781359596410197d7f12158805ec](https://testnet.bscscan.com/address/0xc49ecae854d2781359596410197d7f12158805ec) |
| Judge sandbox auction | [0x82314D174A1B09D1503434dE0CF0933a695F9568](https://testnet.bscscan.com/address/0x82314D174A1B09D1503434dE0CF0933a695F9568) |

## Judge sandbox walkthrough

You do not need to set up multiple wallets or seed an auction yourself.
The demo lists a pre-seeded sandbox auction that already holds **3 real
encrypted bids on BSC testnet** — open it on BscScan and you will see the
bid transactions, with amounts present only as ciphertext handles.

1. Open the [demo](https://nauquu.github.io/sealed-bid-fhe/) and connect a
   wallet on BSC testnet.
2. Get mock USDT from the faucet and shield (wrap) it into cmUSDT. Shield
   a round amount larger than you plan to bid.
3. Place one encrypted bid on the sandbox auction. Watch the UI move
   through encrypting, on-chain, and waiting-for-KMS states, then check
   your bid transaction on BscScan: the amount is not there.
4. End the auction, reveal, and settle. Only the winner, winning bid, and
   second price become public; refunds and the seller payment move as
   confidential transfers.

The whole lifecycle takes under two minutes with a single wallet. The
test suite (6 Hardhat FHE mock tests, all passing) covers Vickrey
pricing and refunds, ties, reserve misses, insufficient balance,
auditor disclosure, and double-bid / bid-after-end rejection.

## Honest limitations

- **Testnet and mock tokens only.** No real funds are involved;
  `MockUSDT` has a public faucet.
- **The wrap amount is public.** Shielding is a plain-to-confidential
  conversion, as with any confidential-token wrapper; everything after
  wrapping is encrypted. Bidders should shield a round amount larger than
  their bid so the wrap does not approximate it.
- **One bid per address**, whole-unit amounts (`euint64`), no partial
  fills.
- **Settlement loops over bidders once.** The per-bid path is O(1), but
  settlement is demo-scale; production would page settlement or use
  pull-based refunds.
- **No unwrap** back to plain mUSDT in this demo; cmUSDT balances
  persist.
- The seller can end the auction early; anyone can end it after the
  deadline.
- FHE operations are asynchronous off-chain (coprocessor/KMS), so the UI
  has to surface encrypting, on-chain, and waiting-for-KMS states rather
  than pretending everything is instant.

## Mainnet readiness

The design is mainnet-shaped, but this deployment is not mainnet-ready,
and we would rather say so plainly. What remains: the Zama Protocol
available on BNB Chain mainnet; a real confidential stablecoin (or an
audited ERC-7984 wrapper with unwrap) instead of mock tokens; an external
security audit of the auction and token contracts; paged or pull-based
settlement so bidder count is not bounded by one transaction; and UX
hardening around asynchronous FHE states and relayer/KMS latency. None of
these require changing the core mechanism — encrypted bids, O(1)
branchless top-two tracking, minimal disclosure, confidential settlement,
and ACL-based auditor access all carry over as they are.

## Links

- Demo: https://nauquu.github.io/sealed-bid-fhe/
- Code: https://github.com/nauquu/sealed-bid-fhe
- Sandbox auction on BscScan: https://testnet.bscscan.com/address/0x82314D174A1B09D1503434dE0CF0933a695F9568
- AuctionFactory on BscScan: https://testnet.bscscan.com/address/0x6808923f7381507cbacb321afac0a1c4b738eace

Built for the BNB Privacy Hackathon, Zama track. Testnet only, mock
tokens — but the bids are really encrypted, and you can verify that
yourself on BscScan.

@zama @BNBCHAIN #ZamaDeveloperProgram
