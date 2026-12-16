# X thread — SealedBid FHE (final, ready to post)

BNB Privacy Hackathon · Zama track · BSC testnet (chain 97)

Handle verification (web search, 2026-12-16): `@BNBCHAIN` is BNB Chain's
official X account. Zama's current official handle is `@zama`, not
`@zama_fhe` (the older handle still appears on some older Zama pages).
Zama's own "Developer Program Season 6: Build on BNB Chain" post on
zama.org instructs participants to tag `@zama` and `@BNBCHAIN` and use
`#ZamaDeveloperProgram` — this thread follows that.

Character counts are raw character counts including full URLs and line
breaks (X additionally shortens links via t.co, so the on-X counts will
be lower). Every post is ≤ 280.

| Post | Characters |
|---|---|
| 1 | 265 |
| 2 | 259 |
| 3 | 276 |
| 4 | 271 |
| 5 | 229 |

---

**Post 1/5**

```
On-chain auctions leak every bid: front-running, sniping, profiling by design.

SealedBid FHE is a Vickrey auction on BNB Chain where bids stay FHE ciphertexts to settlement. Nobody sees your bid — not even BscScan.

Try it: https://nauquu.github.io/sealed-bid-fhe/
```

**Post 2/5**

```
Live on BSC testnet (chain 97) via the Zama Protocol. Sandbox holds 3 seeded encrypted bids:
https://testnet.bscscan.com/address/0x82314D174A1B09D1503434dE0CF0933a695F9568
Factory:
https://testnet.bscscan.com/address/0x6808923f7381507cbacb321afac0a1c4b738eace
```

**Post 3/5**

```
Commit–reveal hides bids only until reveal, then every losing bid is public forever.

With FHE, the contract compares euint64 bids homomorphically, maintaining highest + second-highest in O(1) branchless FHE.select logic. Only winner, winning bid + second price are decrypted.
```

**Post 4/5**

```
Escrow leaks too, so bids are held in cmUSDT, an ERC-7984-style confidential token. Deposits, refunds + seller payment settle confidentially.

For regulated finance, a designated auditor can get selective disclosure via ACL after finalization. Losing bids stay encrypted.
```

**Post 5/5**

```
Try the sandbox: 1 wallet, shield mock USDT, place 1 encrypted bid, then end → reveal → settle.

Demo: https://nauquu.github.io/sealed-bid-fhe/
Code: https://github.com/nauquu/sealed-bid-fhe

@zama @BNBCHAIN #ZamaDeveloperProgram
```
