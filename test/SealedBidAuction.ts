import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';

void describe('SealedBid Vickrey auction with confidential escrow', async function () {
  const connection = await network.create();
  const { fhevm, viem } = connection;
  const [seller, alice, bob, carol, auditor] = await viem.getWalletClients();

  async function setup() {
    const mock = await viem.deployContract('MockUSDT');
    const token = await viem.deployContract('ConfidentialUSDT', [mock.address]);
    const factory = await viem.deployContract('AuctionFactory', [token.address]);
    return { mock, token, factory };
  }

  type Ctx = Awaited<ReturnType<typeof setup>>;

  async function fundBidder(ctx: Ctx, bidder: typeof alice, amount: bigint) {
    const mockAs = await viem.getContractAt('MockUSDT', ctx.mock.address, { client: { wallet: bidder } });
    await mockAs.write.faucet([amount]);
    await mockAs.write.approve([ctx.token.address, amount]);
    const tokenAs = await viem.getContractAt('ConfidentialUSDT', ctx.token.address, { client: { wallet: bidder } });
    await tokenAs.write.wrap([amount]);
    return tokenAs;
  }

  async function confidentialBalance(ctx: Ctx, who: typeof alice) {
    return fhevm.helpers.decryptUint64({
      euint64: await ctx.token.read.confidentialBalanceOf([who.account.address]),
      contractAddress: ctx.token.address,
      userAddress: who.account.address,
    });
  }

  async function createAuction(ctx: Ctx, reserve = 50n, duration = 3600n) {
    await ctx.factory.write.createAuction(['Rare NFT #1', reserve, auditor.account.address, duration]);
    const auctions = await ctx.factory.read.auctions();
    return viem.getContractAt('SealedBidAuction', auctions[auctions.length - 1]);
  }

  async function placeBid(
    ctx: Ctx,
    auction: Awaited<ReturnType<typeof createAuction>>,
    bidder: typeof alice,
    amount: number,
  ) {
    const tokenAs = await viem.getContractAt('ConfidentialUSDT', ctx.token.address, { client: { wallet: bidder } });
    const expiry = BigInt(Math.floor(Date.now() / 1000) + 86400);
    await tokenAs.write.setOperator([auction.address, expiry], { account: bidder.account });
    const enc = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: auction.address,
      userAddress: bidder.account.address,
    });
    const auctionAs = await viem.getContractAt('SealedBidAuction', auction.address, { client: { wallet: bidder } });
    await auctionAs.write.bid([enc.externalEuint64, enc.inputProof], { account: bidder.account });
  }

  async function endAndReveal(auction: Awaited<ReturnType<typeof createAuction>>) {
    await auction.write.endAuction();
    const bid = await fhevm.helpers.decryptPublicUint64WithSignatures({
      euint64: await auction.read.highestBidHandle(),
    });
    const second = await fhevm.helpers.decryptPublicUint64WithSignatures({
      euint64: await auction.read.secondBidHandle(),
    });
    const winner = await fhevm.helpers.decryptPublicAddressWithSignatures({
      eaddress: await auction.read.highestBidderHandle(),
    });
    await auction.write.revealWinningBid([bid.checkSignaturesArgs.abiEncodedCleartexts, bid.checkSignaturesArgs.decryptionProof]);
    await auction.write.revealSecondPrice([
      second.checkSignaturesArgs.abiEncodedCleartexts,
      second.checkSignaturesArgs.decryptionProof,
    ]);
    await auction.write.revealWinner([
      winner.checkSignaturesArgs.abiEncodedCleartexts,
      winner.checkSignaturesArgs.decryptionProof,
    ]);
    return { winningBid: bid.clearValue, secondPrice: second.clearValue, winner: winner.clearValue };
  }

  void it('Vickrey: highest wins, pays second price, losers refunded confidentially', async function () {
    const ctx = await setup();
    await fundBidder(ctx, alice, 1000n);
    await fundBidder(ctx, bob, 1000n);
    await fundBidder(ctx, carol, 1000n);
    const auction = await createAuction(ctx);

    await placeBid(ctx, auction, alice, 100);
    await placeBid(ctx, auction, bob, 250);
    await placeBid(ctx, auction, carol, 180);

    assert.equal(await auction.read.bidCount(), 3n);
    // Escrow left the bidders' confidential balances.
    assert.equal(await confidentialBalance(ctx, bob), 750n);

    const { winningBid, secondPrice, winner } = await endAndReveal(auction);
    assert.equal(winningBid, 250n);
    assert.equal(secondPrice, 180n);
    assert.equal(winner.toLowerCase(), bob.account.address.toLowerCase());

    await auction.write.settle();
    // Bob paid 180, refunded 70 -> 820. Alice/Carol fully refunded. Seller +180.
    assert.equal(await confidentialBalance(ctx, bob), 820n);
    assert.equal(await confidentialBalance(ctx, alice), 1000n);
    assert.equal(await confidentialBalance(ctx, carol), 1000n);
    assert.equal(await confidentialBalance(ctx, seller), 180n);
  });

  void it('tie: first bidder wins and pays the tied price', async function () {
    const ctx = await setup();
    await fundBidder(ctx, alice, 500n);
    await fundBidder(ctx, bob, 500n);
    const auction = await createAuction(ctx);
    await placeBid(ctx, auction, alice, 200);
    await placeBid(ctx, auction, bob, 200);
    const { winningBid, secondPrice, winner } = await endAndReveal(auction);
    assert.equal(winningBid, 200n);
    assert.equal(secondPrice, 200n);
    assert.equal(winner.toLowerCase(), alice.account.address.toLowerCase());
    await auction.write.settle();
    assert.equal(await confidentialBalance(ctx, alice), 300n);
    assert.equal(await confidentialBalance(ctx, seller), 200n);
  });

  void it('below reserve: sale cancelled, everyone refunded', async function () {
    const ctx = await setup();
    await fundBidder(ctx, alice, 500n);
    const auction = await createAuction(ctx, 300n);
    await placeBid(ctx, auction, alice, 100);
    await endAndReveal(auction);
    await auction.write.settle();
    assert.equal(await confidentialBalance(ctx, alice), 500n);
    assert.equal(await auction.read.settled(), true);
  });

  void it('insufficient confidential balance escrows 0 and cannot win', async function () {
    const ctx = await setup();
    await fundBidder(ctx, alice, 100n);
    await fundBidder(ctx, bob, 1000n);
    const auction = await createAuction(ctx);
    await placeBid(ctx, auction, alice, 500); // more than her cmUSDT balance
    await placeBid(ctx, auction, bob, 150);
    const { winningBid, winner } = await endAndReveal(auction);
    assert.equal(winningBid, 150n);
    assert.equal(winner.toLowerCase(), bob.account.address.toLowerCase());
    await auction.write.settle();
    assert.equal(await confidentialBalance(ctx, alice), 100n);
  });

  void it('auditor gets selective disclosure after finalization', async function () {
    const ctx = await setup();
    await fundBidder(ctx, alice, 500n);
    await fundBidder(ctx, bob, 500n);
    const auction = await createAuction(ctx);
    await placeBid(ctx, auction, alice, 120);
    await placeBid(ctx, auction, bob, 90);
    await auction.write.endAuction();
    await auction.write.grantAuditorAccess();
    // Auditor can user-decrypt a losing bid handle.
    const aliceEscrow = await fhevm.helpers.decryptUint64({
      euint64: await auction.read.myEscrowHandle([alice.account.address]),
      contractAddress: auction.address,
      userAddress: auditor.account.address,
    });
    assert.equal(aliceEscrow, 120n);
  });

  void it('rejects double bids and bids after end', async function () {
    const ctx = await setup();
    await fundBidder(ctx, alice, 500n);
    await fundBidder(ctx, bob, 500n);
    const auction = await createAuction(ctx);
    await placeBid(ctx, auction, alice, 10);
    await assert.rejects(placeBid(ctx, auction, alice, 20));
    await auction.write.endAuction();
    await assert.rejects(placeBid(ctx, auction, bob, 20));
  });
});
