import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  type Address,
  type Hex,
} from 'viem';
import { bscTestnet } from 'viem/chains';
import { ZamaSDK } from '@zama-fhe/sdk';
import { createConfig as createViemConfig } from '@zama-fhe/sdk/viem';
import { web } from '@zama-fhe/sdk/web';
import { bscTestnet as fheBscTestnet } from '@zama-fhe/sdk/chains';
import abis from './abis.json';
import deployment from './deployment.json';

const RPC = 'https://bsc-testnet.bnbchain.org';
const EXPLORER = 'https://testnet.bscscan.com';
const chain = { ...bscTestnet, rpcUrls: { default: { http: [RPC] } } };
const publicClient = createPublicClient({ chain, transport: http(RPC) });

const dep = deployment as unknown as {
  mockUsdt?: Address;
  confidentialUsdt?: Address;
  auctionFactory?: Address;
  sandboxAuction?: Address;
  seedBids?: { address: string; bidTx: string }[];
};

const $ = (id: string) => document.getElementById(id)!;
const statusEl = $('status');

function setStatus(msg: string, isError = false, busy = false) {
  statusEl.innerHTML = '';
  if (busy) {
    const spin = document.createElement('span');
    spin.className = 'spinner';
    spin.setAttribute('aria-hidden', 'true');
    statusEl.appendChild(spin);
  }
  statusEl.appendChild(document.createTextNode(msg));
  statusEl.className = 'status' + (isError ? ' error' : '') + (busy ? ' busy' : '');
}
function setBusy(msg: string) {
  setStatus(msg, false, true);
}
function clearStatus() {
  statusEl.className = 'status hidden';
}
function short(addr?: string) {
  return addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : '';
}
function txLink(hash: string) {
  return `<a href="${EXPLORER}/tx/${hash}" target="_blank" rel="noreferrer">${short(hash)}</a>`;
}
function addrLink(addr: string) {
  return `<a href="${EXPLORER}/address/${addr}" target="_blank" rel="noreferrer">${short(addr)}</a>`;
}

let account: Address | undefined;
let walletClient: ReturnType<typeof createWalletClient> | undefined;
let sdk: ZamaSDK | undefined;
let selectedAuction: Address | undefined;

async function read(address: Address, abi: never, functionName: string, args: unknown[] = []) {
  return publicClient.readContract({ address, abi, functionName, args } as never);
}
async function write(address: Address, abi: never, functionName: string, args: unknown[] = []) {
  if (!walletClient || !account) throw new Error('Connect wallet first');
  setBusy('Confirm the transaction in your wallet…');
  const hash = await walletClient.writeContract({ address, abi, functionName, args, account } as never);
  setBusy(`Transaction sent ${short(hash)} — waiting for on-chain confirmation…`);
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

async function connect() {
  setBusy('Connecting wallet — approve in your wallet if prompted…');
  const eth = (window as unknown as { ethereum?: never }).ethereum;
  if (!eth) {
    setStatus('No wallet found. Install MetaMask (or another EVM wallet) and reload.', true);
    return;
  }
  walletClient = createWalletClient({ chain, transport: custom(eth) });
  const [addr] = await walletClient.requestAddresses();
  account = addr;
  try {
    await walletClient.switchChain({ id: 97 });
  } catch {
    await walletClient.addChain({ chain });
    await walletClient.switchChain({ id: 97 });
  }
  sdk = new ZamaSDK(
    createViemConfig({
      chains: [{ ...fheBscTestnet, network: RPC }],
      publicClient,
      walletClient,
      relayers: { [97]: web() },
    }),
  );
  $('connectBtn').textContent = short(account);
  $('walletInfo').innerHTML = `Connected <b>${account}</b> on BSC testnet. Need tBNB for gas? <a href="https://ghostchain.io/faucet/bnb-testnet/" target="_blank" rel="noreferrer">GHOST faucet</a> (0.01/day). Then shield mock USDT below.`;
  for (const id of ['faucetBtn', 'wrapBtn', 'balanceBtn', 'createBtn', 'createSandboxBtn', 'createSandboxBtn2', 'bidBtn', 'endBtn', 'revealBtn', 'settleBtn']) {
    ($(id) as HTMLButtonElement).disabled = false;
  }
  setStatus('Wallet connected. FHE encryption runs in your browser; first bid downloads FHE keys and may take a moment.');
  await refreshAuctions();
}

async function refreshAuctions() {
  const list = $('auctionList');
  if (!dep.auctionFactory) {
    list.textContent = 'Contracts not deployed yet. Run npm run deploy:bsc, then rebuild the frontend.';
    return;
  }
  const addresses = (await read(dep.auctionFactory, abis.AuctionFactory as never, 'auctions')) as Address[];
  if (!addresses.length) {
    list.textContent = 'No auctions yet — create one below.';
    return;
  }
  list.innerHTML = '';
  for (const addr of [...addresses].reverse()) {
    const [itemName, bidCount, ended, reserve, deadline] = await Promise.all([
      read(addr, abis.SealedBidAuction as never, 'itemName') as Promise<string>,
      read(addr, abis.SealedBidAuction as never, 'bidCount') as Promise<bigint>,
      read(addr, abis.SealedBidAuction as never, 'ended') as Promise<boolean>,
      read(addr, abis.SealedBidAuction as never, 'reservePrice') as Promise<bigint>,
      read(addr, abis.SealedBidAuction as never, 'deadline') as Promise<bigint>,
    ]);
    const div = document.createElement('div');
    div.className = 'auction' + (addr === selectedAuction ? ' selected' : '');
    const isSandbox = dep.sandboxAuction?.toLowerCase() === addr.toLowerCase();
    div.innerHTML = `<span class="title">${itemName}</span>
      ${isSandbox ? '<span class="badge">judge sandbox · 3 seeded bids</span>' : ''}
      <span class="badge ${ended ? 'ended' : 'live'}">${ended ? 'ended' : 'live'}</span>
      <div class="muted">${bidCount} encrypted bid(s) · reserve ${reserve} cmUSDT · deadline ${new Date(Number(deadline) * 1000).toLocaleString()} · ${addrLink(addr)}</div>`;
    div.onclick = () => selectAuction(addr, itemName);
    list.appendChild(div);
    if (isSandbox) updateSandboxExpiry(deadline, ended);
    if (isSandbox && !selectedAuction) await selectAuction(addr, itemName);
  }
}

function updateSandboxExpiry(deadline: bigint, ended: boolean) {
  const el = document.getElementById('sandboxExpiry');
  if (!el || !dep.sandboxAuction) return;
  const expiry = new Date(Number(deadline) * 1000);
  const expired = ended || expiry.getTime() < Date.now();
  el.className = 'expiry' + (expired ? ' expired' : ' muted');
  el.innerHTML = expired
    ? `⚠️ Judge sandbox ${addrLink(dep.sandboxAuction)} expired/ended on ${expiry.toLocaleString()} — use <b>Create New Auction</b> below for a fresh sandbox.`
    : `Judge sandbox ${addrLink(dep.sandboxAuction)} is live until <b>${expiry.toLocaleString()}</b>. After that, use <b>Create New Auction</b> for a fresh sandbox.`;
}

async function selectAuction(addr: Address, itemName?: string) {
  selectedAuction = addr;
  $('detailTitle').textContent = itemName ?? 'Auction';
  await refreshDetail();
  await refreshAuctionsSelection();
}
async function refreshAuctionsSelection() {
  document.querySelectorAll('.auction').forEach((el) => el.classList.remove('selected'));
}
async function refreshDetail() {
  if (!selectedAuction) return;
  const a = selectedAuction;
  const [bidCount, ended, settled, winner, winningBid, secondPrice, seller] = await Promise.all([
    read(a, abis.SealedBidAuction as never, 'bidCount') as Promise<bigint>,
    read(a, abis.SealedBidAuction as never, 'ended') as Promise<boolean>,
    read(a, abis.SealedBidAuction as never, 'settled') as Promise<boolean>,
    read(a, abis.SealedBidAuction as never, 'winner') as Promise<Address>,
    read(a, abis.SealedBidAuction as never, 'winningBid') as Promise<bigint>,
    read(a, abis.SealedBidAuction as never, 'secondPrice') as Promise<bigint>,
    read(a, abis.SealedBidAuction as never, 'seller') as Promise<Address>,
  ]);
  let html = `Contract ${addrLink(a)} · seller ${addrLink(seller)} · ${bidCount} encrypted bid(s) · ${ended ? 'ended' : 'live'}${settled ? ' · settled' : ''}`;
  if (dep.sandboxAuction?.toLowerCase() === a.toLowerCase() && dep.seedBids?.length) {
    html += `<br/>Seeded bids on-chain (amounts are ciphertext): ${dep.seedBids.map((s) => txLink(s.bidTx)).join(' · ')}`;
  }
  if (winner && !/^0x0+$/.test(winner)) {
    html += `<br/><b>Winner ${addrLink(winner)} · winning bid ${winningBid} cmUSDT · pays second price ${secondPrice} cmUSDT</b>`;
  }
  $('detailInfo').innerHTML = html;
}

async function guard(fn: () => Promise<void>) {
  // Disable action buttons while an FHE/tx operation runs (5-10s) so judges
  // get clear processing feedback and cannot double-submit.
  const buttons = [...document.querySelectorAll('button')] as HTMLButtonElement[];
  const wasEnabled = buttons.filter((b) => !b.disabled);
  for (const b of wasEnabled) b.disabled = true;
  document.body.classList.add('processing');
  try {
    clearStatus();
    await fn();
  } catch (e) {
    setStatus(e instanceof Error ? e.message.slice(0, 400) : String(e), true);
  } finally {
    document.body.classList.remove('processing');
    for (const b of wasEnabled) b.disabled = false;
  }
}

$('connectBtn').onclick = () => guard(connect);
$('refreshBtn').onclick = () => guard(refreshAuctions);

$('faucetBtn').onclick = () =>
  guard(async () => {
    setBusy('Minting 1,000 mock USDT from the faucet…');
    const hash = await write(dep.mockUsdt!, abis.MockUSDT as never, 'faucet', [1000n]);
    setStatus(`Minted 1,000 mUSDT. Tx ${short(hash)}`);
  });

$('wrapBtn').onclick = () =>
  guard(async () => {
    setBusy('Shielding: approving mUSDT, then wrapping into encrypted cmUSDT (FHE, ~5-10s)…');
    await write(dep.mockUsdt!, abis.MockUSDT as never, 'approve', [dep.confidentialUsdt!, 1000n]);
    const hash = await write(dep.confidentialUsdt!, abis.ConfidentialUSDT as never, 'wrap', [1000n]);
    setStatus(`Shielded 1,000 mUSDT into encrypted cmUSDT. Tx ${short(hash)}`);
  });

$('balanceBtn').onclick = () =>
  guard(async () => {
    if (!sdk || !account) throw new Error('Connect wallet first');
    setBusy('Requesting decryption permit and decrypting your balance via KMS (~5-10s)…');
    const handle = (await read(dep.confidentialUsdt!, abis.ConfidentialUSDT as never, 'confidentialBalanceOf', [
      account,
    ])) as Hex;
    const values = await sdk.decryption.decryptValues([
      { encryptedValue: handle, contractAddress: dep.confidentialUsdt! },
    ]);
    $('balanceInfo').textContent = `Your cmUSDT balance: ${values[handle]} (only you can decrypt this)`;
    clearStatus();
  });

async function createAuction(item: string, reserve: bigint, hours: bigint) {
  setBusy('Creating your auction on-chain…');
  const hash = await write(dep.auctionFactory!, abis.AuctionFactory as never, 'createAuction', [
    item,
    reserve,
    '0x0000000000000000000000000000000000000000',
    hours * 3600n,
  ]);
  setStatus(`Auction created. Tx ${short(hash)} — shield mUSDT, then place your encrypted bid on it below.`);
  await refreshAuctions();
  // Select the newest auction (last created) so judges can bid immediately.
  const addresses = (await read(dep.auctionFactory!, abis.AuctionFactory as never, 'auctions')) as Address[];
  if (addresses.length) await selectAuction(addresses[addresses.length - 1], item);
}

$('createBtn').onclick = () =>
  guard(async () => {
    const item = ($('newItem') as HTMLInputElement).value || 'Sealed auction';
    const reserve = BigInt(($('newReserve') as HTMLInputElement).value || '0');
    const hours = BigInt(($('newHours') as HTMLInputElement).value || '24');
    await createAuction(item, reserve, hours);
  });

// One-click fresh judge sandbox: 7-day duration, reserve 50 cmUSDT.
const createSandbox = () =>
  guard(async () => {
    if (!account) throw new Error('Connect wallet first, then create a fresh sandbox auction.');
    await createAuction('Judge sandbox — fresh', 50n, 168n);
  });
$('createSandboxBtn').onclick = createSandbox;
$('createSandboxBtn2').onclick = createSandbox;

$('bidBtn').onclick = () =>
  guard(async () => {
    if (!sdk || !account || !selectedAuction) throw new Error('Connect wallet and select an auction');
    const amount = BigInt(($('bidAmount') as HTMLInputElement).value || '0');
    if (amount <= 0n) throw new Error('Enter a bid amount');
    setBusy('Authorizing auction as operator for your cmUSDT…');
    await write(dep.confidentialUsdt!, abis.ConfidentialUSDT as never, 'setOperator', [
      selectedAuction,
      BigInt(Math.floor(Date.now() / 1000) + 30 * 86400),
    ]);
    setBusy('Encrypting bid + generating ZK proof in your browser (~5-10s; first time downloads FHE keys)…');
    const enc = await sdk.relayer.encryptValue({
      value: { type: 'euint64', value: amount },
      contractAddress: selectedAuction,
      userAddress: account,
    });
    setBusy('Submitting encrypted bid — escrow moves confidentially…');
    const hash = await write(selectedAuction, abis.SealedBidAuction as never, 'bid', [
      enc.encryptedValue,
      enc.inputProof,
    ]);
    setStatus(`Sealed bid placed. Tx ${short(hash)} — BscScan shows only ciphertext.`);
    await refreshDetail();
    await refreshAuctions();
  });

$('endBtn').onclick = () =>
  guard(async () => {
    if (!selectedAuction) throw new Error('Select an auction');
    setBusy('Ending auction on-chain…');
    const hash = await write(selectedAuction, abis.SealedBidAuction as never, 'endAuction');
    setStatus(`Auction ended. Tx ${short(hash)} — now reveal the result.`);
    await refreshDetail();
  });

$('revealBtn').onclick = () =>
  guard(async () => {
    if (!sdk || !selectedAuction) throw new Error('Connect wallet and select an auction');
    const a = selectedAuction;
    const jobs: [string, string][] = [
      ['highestBidHandle', 'revealWinningBid'],
      ['secondBidHandle', 'revealSecondPrice'],
      ['highestBidderHandle', 'revealWinner'],
    ];
    for (const [getter, revealer] of jobs) {
      setBusy(`Waiting for KMS public decryption (${getter}) — FHE reveal takes ~5-10s…`);
      const handle = (await read(a, abis.SealedBidAuction as never, getter)) as Hex;
      const res = await sdk.relayer.decryptPublicValuesWithSignatures({ encryptedValues: [handle] });
      await write(a, abis.SealedBidAuction as never, revealer, [
        res.checkSignaturesArgs.abiEncodedCleartexts,
        res.checkSignaturesArgs.decryptionProof,
      ]);
    }
    setStatus('Winner and prices revealed on-chain with KMS signatures verified by the contract.');
    await refreshDetail();
  });

$('settleBtn').onclick = () =>
  guard(async () => {
    if (!selectedAuction) throw new Error('Select an auction');
    setBusy('Settling: confidential refunds + seller payment (~5-10s)…');
    const hash = await write(selectedAuction, abis.SealedBidAuction as never, 'settle');
    setStatus(`Settled. Tx ${short(hash)} — refunds and seller payment moved as confidential transfers.`);
    await refreshDetail();
  });

if (dep.auctionFactory) {
  $('contractLinks').innerHTML =
    `Factory ${addrLink(dep.auctionFactory)} · cmUSDT ${addrLink(dep.confidentialUsdt!)} · mUSDT ${addrLink(dep.mockUsdt!)}`;
}
refreshAuctions().catch((e) => setStatus(String(e).slice(0, 300), true));
