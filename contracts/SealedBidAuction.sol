// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, eaddress, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ConfidentialUSDT} from "./ConfidentialUSDT.sol";

/// @title SealedBidAuction — Vickrey (second-price) sealed-bid auction with
///        FHE-encrypted bids and confidential escrow on BNB Smart Chain.
/// @notice How it works:
///         1. Bidders shield mUSDT into cmUSDT (ERC-7984-style confidential
///            token) and authorize this auction as operator.
///         2. bid() escrows the encrypted bid amount via confidentialTransferFrom.
///            Neither the bid nor the escrow deposit amount ever appears in
///            plaintext on-chain — BscScan shows only ciphertext handles.
///         3. Highest and second-highest bids are maintained incrementally in
///            O(1) per bid with branchless FHE.select logic. No loops, no
///            reverts on encrypted conditions.
///         4. endAuction() makes ONLY the winning bid, the second price and the
///            winner address publicly decryptable. Losing bids stay encrypted.
///         5. settle() refunds losers in full, refunds the winner the
///            difference, and pays the seller the second price — all as
///            confidential transfers. If the winning bid is below the public
///            reserve, the sale is cancelled and everyone is refunded.
///         6. A designated auditor can be granted ACL read access to the full
///            session after finalization (selective disclosure for regulated
///            confidential finance).
contract SealedBidAuction is ZamaBscConfig {
    ConfidentialUSDT public immutable token;
    address public immutable seller;
    address public immutable auditor;
    string public itemName;
    uint64 public immutable reservePrice;
    uint256 public immutable deadline;

    bool public ended;
    bool public settled;
    bool public auditorGranted;

    // Publicly revealed results (after endAuction + reveal calls)
    address public winner;
    uint64 public winningBid;
    uint64 public secondPrice;
    bool public winnerRevealed;
    bool public winningBidRevealed;
    bool public secondPriceRevealed;

    uint256 public bidCount;
    address[] private _bidders;
    mapping(address => euint64) private _escrow;
    mapping(address => bool) public hasBid;

    euint64 private _highestBid;
    euint64 private _secondBid;
    eaddress private _highestBidder;

    event BidPlaced(address indexed bidder, uint256 bidCount);
    event AuctionEnded(uint256 bidCount);
    event WinnerRevealed(address indexed winner);
    event WinningBidRevealed(uint64 winningBid);
    event SecondPriceRevealed(uint64 secondPrice);
    event Settled(bool saleCompleted, uint64 pricePaid);
    event AuditorAccessGranted(address indexed auditor);

    error AuctionAlreadyEnded();
    error AuctionNotEnded();
    error DeadlinePassed();
    error DeadlineNotReached();
    error NoBids();
    error AlreadyRevealed();
    error AlreadyBid();
    error NotFullyRevealed();
    error AlreadySettled();
    error OnlySeller();
    error NoAuditor();

    constructor(
        ConfidentialUSDT _token,
        address _seller,
        address _auditor,
        string memory _itemName,
        uint64 _reservePrice,
        uint256 durationSeconds
    ) {
        token = _token;
        seller = _seller;
        auditor = _auditor;
        itemName = _itemName;
        reservePrice = _reservePrice;
        deadline = block.timestamp + durationSeconds;
    }

    /// @notice Place a sealed bid. The encrypted amount is escrowed from your
    ///         cmUSDT balance (authorize this contract via token.setOperator
    ///         first). One bid per address; if your confidential balance is
    ///         insufficient the escrowed amount is 0 and the bid does not count.
    function bid(externalEuint64 encryptedBid, bytes calldata inputProof) external {
        if (ended) revert AuctionAlreadyEnded();
        if (block.timestamp >= deadline) revert DeadlinePassed();
        if (hasBid[msg.sender]) revert AlreadyBid();

        euint64 amount = FHE.fromExternal(encryptedBid, inputProof);
        FHE.allowThis(amount);
        FHE.allow(amount, address(token));
        euint64 escrowed = token.confidentialTransferFrom(msg.sender, address(this), amount);

        hasBid[msg.sender] = true;
        _bidders.push(msg.sender);
        bidCount += 1;
        _escrow[msg.sender] = escrowed;
        FHE.allowThis(escrowed);
        FHE.allow(escrowed, msg.sender);

        // Branchless Vickrey update, O(1):
        //   candidate for second price is the old highest if this bid takes
        //   the lead, otherwise this bid; second = max(second, candidate).
        if (!FHE.isInitialized(_highestBid)) {
            _highestBid = escrowed;
            _secondBid = FHE.asEuint64(0);
            _highestBidder = FHE.asEaddress(msg.sender);
        } else {
            ebool isTop = FHE.gt(escrowed, _highestBid);
            euint64 secondCandidate = FHE.select(isTop, _highestBid, escrowed);
            _secondBid = FHE.max(_secondBid, secondCandidate);
            _highestBid = FHE.select(isTop, escrowed, _highestBid);
            _highestBidder = FHE.select(isTop, FHE.asEaddress(msg.sender), _highestBidder);
        }
        FHE.allowThis(_highestBid);
        FHE.allowThis(_secondBid);
        FHE.allowThis(_highestBidder);

        emit BidPlaced(msg.sender, bidCount);
    }

    /// @notice End the auction (seller anytime, anyone after deadline). Only
    ///         winning bid, second price and winner become decryptable.
    function endAuction() external {
        if (ended) revert AuctionAlreadyEnded();
        if (msg.sender != seller && block.timestamp < deadline) revert DeadlineNotReached();
        if (bidCount == 0) revert NoBids();

        ended = true;
        FHE.makePubliclyDecryptable(_highestBid);
        FHE.makePubliclyDecryptable(_secondBid);
        FHE.makePubliclyDecryptable(_highestBidder);
        emit AuctionEnded(bidCount);
    }

    function revealWinningBid(bytes calldata cleartexts, bytes calldata decryptionProof) external {
        if (!ended) revert AuctionNotEnded();
        if (winningBidRevealed) revert AlreadyRevealed();
        _check(_highestBid, cleartexts, decryptionProof);
        winningBid = abi.decode(cleartexts, (uint64));
        winningBidRevealed = true;
        emit WinningBidRevealed(winningBid);
    }

    function revealSecondPrice(bytes calldata cleartexts, bytes calldata decryptionProof) external {
        if (!ended) revert AuctionNotEnded();
        if (secondPriceRevealed) revert AlreadyRevealed();
        _check(_secondBid, cleartexts, decryptionProof);
        secondPrice = abi.decode(cleartexts, (uint64));
        secondPriceRevealed = true;
        emit SecondPriceRevealed(secondPrice);
    }

    function revealWinner(bytes calldata cleartexts, bytes calldata decryptionProof) external {
        if (!ended) revert AuctionNotEnded();
        if (winnerRevealed) revert AlreadyRevealed();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(_highestBidder);
        FHE.checkSignatures(handles, cleartexts, decryptionProof);
        winner = abi.decode(cleartexts, (address));
        winnerRevealed = true;
        emit WinnerRevealed(winner);
    }

    /// @notice Refund losers, refund the winner's difference, pay the seller the
    ///         second price. All movements are confidential transfers. If the
    ///         winning bid missed the reserve, everyone is refunded in full.
    /// @dev Loops over bidders once at settlement (demo-scale auctions). The
    ///      per-bid path is O(1); a production version would page settlement.
    function settle() external {
        if (!ended) revert AuctionNotEnded();
        if (!winnerRevealed || !winningBidRevealed || !secondPriceRevealed) revert NotFullyRevealed();
        if (settled) revert AlreadySettled();
        settled = true;

        bool saleCompleted = winningBid >= reservePrice && winningBid > 0;
        uint64 pricePaid = saleCompleted ? secondPrice : 0;
        // Winner never pays more than their bid, and at least the reserve
        // when only one bid cleared it (second price may be 0 then).
        if (saleCompleted && pricePaid < reservePrice) pricePaid = reservePrice;

        for (uint256 i = 0; i < _bidders.length; i++) {
            address bidder = _bidders[i];
            euint64 escrowed = _escrow[bidder];
            euint64 refund = escrowed;
            if (saleCompleted && bidder == winner) {
                refund = FHE.sub(escrowed, FHE.asEuint64(pricePaid));
            }
            FHE.allowThis(refund);
            FHE.allow(refund, address(token));
            token.confidentialTransferFrom(address(this), bidder, refund);
        }

        if (saleCompleted && pricePaid > 0) {
            euint64 payment = FHE.asEuint64(pricePaid);
            FHE.allowThis(payment);
            FHE.allow(payment, address(token));
            token.confidentialTransferFrom(address(this), seller, payment);
        }

        emit Settled(saleCompleted, pricePaid);
    }

    /// @notice Grant the designated auditor ACL read access to every bid and
    ///         the result handles. Seller-only, after the auction ends.
    function grantAuditorAccess() external {
        if (msg.sender != seller) revert OnlySeller();
        if (!ended) revert AuctionNotEnded();
        if (auditor == address(0)) revert NoAuditor();
        auditorGranted = true;
        FHE.allow(_highestBid, auditor);
        FHE.allow(_secondBid, auditor);
        FHE.allow(_highestBidder, auditor);
        for (uint256 i = 0; i < _bidders.length; i++) {
            FHE.allow(_escrow[_bidders[i]], auditor);
        }
        emit AuditorAccessGranted(auditor);
    }

    function _check(euint64 handle, bytes calldata cleartexts, bytes calldata decryptionProof) internal {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(handle);
        FHE.checkSignatures(handles, cleartexts, decryptionProof);
    }

    function highestBidHandle() external view returns (euint64) {
        return _highestBid;
    }

    function secondBidHandle() external view returns (euint64) {
        return _secondBid;
    }

    function highestBidderHandle() external view returns (eaddress) {
        return _highestBidder;
    }

    function myEscrowHandle(address bidder) external view returns (euint64) {
        return _escrow[bidder];
    }

    function bidders() external view returns (address[] memory) {
        return _bidders;
    }

    function timeLeft() external view returns (uint256) {
        if (block.timestamp >= deadline) return 0;
        return deadline - block.timestamp;
    }
}

/// @title AuctionFactory — create and list sealed-bid Vickrey auctions
contract AuctionFactory {
    ConfidentialUSDT public immutable token;
    address[] private _auctions;

    event AuctionCreated(address indexed auction, address indexed seller, string itemName, uint256 deadline);

    constructor(ConfidentialUSDT _token) {
        token = _token;
    }

    function createAuction(string calldata itemName, uint64 reservePrice, address auditor, uint256 durationSeconds)
        external
        returns (address)
    {
        SealedBidAuction auction = new SealedBidAuction(token, msg.sender, auditor, itemName, reservePrice, durationSeconds);
        _auctions.push(address(auction));
        emit AuctionCreated(address(auction), msg.sender, itemName, auction.deadline());
        return address(auction);
    }

    function auctions() external view returns (address[] memory) {
        return _auctions;
    }

    function auctionCount() external view returns (uint256) {
        return _auctions.length;
    }
}
