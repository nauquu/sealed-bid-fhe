# HackQuest submission package — SealedBid FHE (BNB Privacy, Zama track)

Deadline: 15 Jan 2027 23:59 UTC (06:59 VN 16/01/2027). Registered via GitHub nauquu.
User delegated all approvals; X account full authority granted 2026-12-16.

## Four required links
- Codebase: https://github.com/nauquu/sealed-bid-fhe
- App website (live demo, verified HTTP 200, bundle contains sandbox+factory addresses): https://nauquu.github.io/sealed-bid-fhe/
- X post: thread text ready in docs/x-thread.md (5 posts, all ≤280 chars, tags @zama @BNBCHAIN #ZamaDeveloperProgram). POST VIA BROWSER using existing X login; if login/2FA needed, report — no passwords in chat.
- Video pitch: docs/pitch-video.mp4 (2:57, 1920x1080, 5.7 MB, Piper TTS narration, burned subtitles + pitch-video.srt). Needs a hosted link: upload via HackQuest form if it accepts file upload, else YouTube/Loom via browser if logged in, else report blocker.

## Project fields (suggested)
- Name: SealedBid FHE
- Track: Zama (confidential finance on BNB Chain)
- One-liner: Vickrey sealed-bid auction on BNB Chain where bids and escrow stay FHE-encrypted from submission to settlement — nobody sees your bid, not even BscScan.
- Description: use docs/article.md (1,185 words) or README.md.
- Contracts (BSC testnet chain 97): AuctionFactory 0x6808923f7381507cbacb321afac0a1c4b738eace; ConfidentialUSDT 0xe1591c2281ab56603a1794885be4790819cbfd13; MockUSDT 0xc49ecae854d2781359596410197d7f12158805ec; sandbox auction 0x82314D174A1B09D1503434dE0CF0933a695F9568 (3 seeded encrypted bids).
- WARNING: sandbox auction expires ~23/12/2026 (7-day duration from 16/12). If judges/demo after that, create fresh sandbox (deployer ~0.005988 tBNB enough), update frontend deployment.json + README, rebuild, redeploy gh-pages.

## Requirements verified (public sources)
- General: codebase + app website + X post + video pitch (hackquest.io/hackathons/BNB-Privacy-Hackathon). No article alternative in general submission; Zama track allows thread or article published on X. X thread satisfies both.
- Zama track: 10,000 cUSDT, up to 5 winners (3,500/2,500/2,000/1,000/1,000); app on Zama Protocol BSC testnet; contracts+frontend code; live demo website; docs; 3-min video; X thread/article. Judging: use case, confidentiality design, functionality, UX, mainnet readiness.
- Unverified (login-only): form field validation for X/video links, team-size rule, prize-wallet collection step (generic HackQuest flow includes Connect Wallet — do NOT connect personal wallet; if required, stop and report), Vietnam eligibility not positively confirmed (no exclusion found).

## Remaining browser steps for parent agent
1. Gemini round-2 critique: send demo URL + repo + video plan to https://gemini.google.com/u/0/app/3b6076b0ab5dfda3 signed "Muse"; apply worthwhile fixes.
2. Post X thread from docs/x-thread.md via browser (existing login only).
3. Host video link (HackQuest upload / YouTube / Loom as available).
4. Fill + submit HackQuest project; verify status; report project URL. Stop if personal-wallet connection or X login credentials required.
5. Close finished browser windows promptly.
