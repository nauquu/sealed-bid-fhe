// Deploy MockUSDT + ConfidentialUSDT + AuctionFactory to BSC testnet (chain 97)
// and seed a judge sandbox auction with 3 real encrypted bids.
//
// Usage:  npm run deploy:bsc
// Key:    DEPLOYER_PRIVATE_KEY env, or ../.deployer-key file (throwaway, testnet only)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, parseEther, type Hex } from 'viem';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { ZamaSDK, memoryStorage } from '@zama-fhe/sdk';
import { createConfig as createViemConfig } from '@zama-fhe/sdk/viem';
import { node } from '@zama-fhe/sdk/node';
import { bscTestnet as fheBscTestnet } from '@zama-fhe/sdk/chains';

const RPC = process.env.BSC_TESTNET_RPC ?? 'https://bsc-testnet.bnbchain.org';
const chain = { ...bscTestnet, rpcUrls: { default: { http: [RPC] } } };
const publicClient = createPublicClient({ chain, transport: http(RPC) });

function loadKey(): Hex {
  if (process.env.DEPLOYER_PRIVATE_KEY) return process.env.DEPLOYER_PRIVATE_KEY as Hex;
  const path = new URL('../../.deployer-key', import.meta.url).pathname;
  if (existsSync(path)) return readFileSync(path, 'utf8').trim() as Hex;
  throw new Error('Set DEPLOYER_PRIVATE_KEY or create ../.deployer-key');
}

function artifact(name: string) {
  const file = name === 'AuctionFactory' || name === 'SealedBidAuction' ? 'SealedBidAuction' : name;
  const path = new URL(`../artifacts/contracts/${file}.sol/${name}.json`, import.meta.url).pathname;
  const json = JSON.parse(readFileSync(path, 'utf8'));
  return { abi: json.abi, bytecode: json.bytecode as Hex };
}

async function main() {
  const deployer = privateKeyToAccount(loadKey());
  const wallet = createWalletClient({ account: deployer, chain, transport: http(RPC) });
  const balance = await publicClient.getBalance({ address: deployer.address });
  console.log('Deployer', deployer.address, 'balance', balance.toString(), 'wei');
  if (balance === 0n) {
    console.error('No tBNB. Fund the deployer from a BSC testnet faucet first, then re-run.');
    process.exit(1);
  }

  const txs: Record<string, string> = {};
  async function deploy(name: string, args: unknown[] = []) {
    const { abi, bytecode } = artifact(name);
    const hash = await wallet.deployContract({ abi, bytecode, args });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (!receipt.contractAddress) throw new Error(`deploy ${name} failed`);
    txs[`deploy:${name}`] = hash;
    console.log(name, receipt.contractAddress, hash);
    return { address: receipt.contractAddress, abi };
  }

  const mock = await deploy('MockUSDT');
  const token = await deploy('ConfidentialUSDT', [mock.address]);
  const factory = await deploy('AuctionFactory', [token.address]);

  // --- Seed sandbox auction -------------------------------------------------
  const auditor = privateKeyToAccount(generatePrivateKey());
  const createHash = await wallet.writeContract({
    address: factory.address,
    abi: factory.abi,
    functionName: 'createAuction',
    args: ['Sandbox: Rare NFT #1 (judge demo)', 50n, auditor.address, 7n * 24n * 3600n],
  });
  await publicClient.waitForTransactionReceipt({ hash: createHash });
  txs['sandbox:createAuction'] = createHash;
  const auctions = (await publicClient.readContract({
    address: factory.address,
    abi: factory.abi,
    functionName: 'auctions',
  })) as Hex[];
  const auctionAddress = auctions[auctions.length - 1];
  const auctionAbi = artifact('SealedBidAuction').abi;
  console.log('Sandbox auction', auctionAddress);

  // Three seeded bidders with real encrypted bids: 100 / 250 / 180 cmUSDT.
  const seedBids = [100, 250, 180];
  const seedInfo: { address: string; bidTx: string }[] = [];
  for (const amount of seedBids) {
    const bidder = privateKeyToAccount(generatePrivateKey());
    const bidderWallet = createWalletClient({ account: bidder, chain, transport: http(RPC) });
    const fundHash = await wallet.sendTransaction({ to: bidder.address, value: parseEther('0.001') });
    await publicClient.waitForTransactionReceipt({ hash: fundHash });

    const sdk = new ZamaSDK(
      createViemConfig({
        chains: [{ ...fheBscTestnet, network: RPC }],
        publicClient,
        walletClient: bidderWallet,
        storage: memoryStorage,
        relayers: { [97]: node() },
      }),
    );

    async function write(address: Hex, abi: never, functionName: string, args: unknown[]) {
      const hash = await bidderWallet.writeContract({ address, abi, functionName, args } as never);
      await publicClient.waitForTransactionReceipt({ hash });
      return hash;
    }
    await write(mock.address, mock.abi, 'faucet', [1000n]);
    await write(mock.address, mock.abi, 'approve', [token.address, 1000n]);
    await write(token.address, token.abi, 'wrap', [1000n]);
    await write(token.address, token.abi, 'setOperator', [
      auctionAddress,
      BigInt(Math.floor(Date.now() / 1000) + 30 * 86400),
    ]);
    const enc = await sdk.relayer.encryptValue({
      value: { type: 'euint64', value: BigInt(amount) },
      contractAddress: auctionAddress,
      userAddress: bidder.address,
    });
    const bidHash = await write(auctionAddress, auctionAbi, 'bid', [enc.encryptedValue, enc.inputProof]);
    console.log('Seed bid', amount, 'by', bidder.address, bidHash);
    seedInfo.push({ address: bidder.address, bidTx: bidHash });
  }

  const deployment = {
    chainId: 97,
    rpc: RPC,
    deployer: deployer.address,
    mockUsdt: mock.address,
    confidentialUsdt: token.address,
    auctionFactory: factory.address,
    sandboxAuction: auctionAddress,
    auditor: auditor.address,
    seedBids: seedInfo,
    txs,
    deployedAt: new Date().toISOString(),
  };
  writeFileSync(new URL('../deployment.json', import.meta.url).pathname, JSON.stringify(deployment, null, 2));
  writeFileSync(
    new URL('../frontend/src/deployment.json', import.meta.url).pathname,
    JSON.stringify(deployment, null, 2),
  );
  console.log('Wrote deployment.json');
  // Zama SDK relayer keeps the event loop alive; exit explicitly.
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
