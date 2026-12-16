// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {MockUSDT} from "./MockUSDT.sol";

/// @title ConfidentialUSDT — ERC-7984-style confidential wrapper over MockUSDT
/// @notice Balances and transfer amounts are FHE-encrypted (euint64 handles).
///         Observers see that a transfer happened, never how much. Wrapping is
///         public (the wrapped amount is visible, as with any shield step);
///         everything after wrapping stays encrypted.
/// @dev Interface follows ERC-7984 naming: confidentialTransfer,
///      confidentialTransferFrom, confidentialBalanceOf, setOperator.
///      Implemented directly on fhevm-solidity 0.14.x because the published
///      OpenZeppelin confidential-contracts release pins fhEVM 0.11.1, which
///      predates the BSC testnet deployment.
contract ConfidentialUSDT is ZamaBscConfig {
    string public name = "Confidential Mock USDT";
    string public symbol = "cmUSDT";
    uint8 public decimals = 0;

    MockUSDT public immutable underlying;

    mapping(address => euint64) private _balances;
    mapping(address => mapping(address => uint256)) private _operatorExpiry;

    event Wrapped(address indexed account, uint64 amount);
    event ConfidentialTransfer(address indexed from, address indexed to, euint64 amount);
    event OperatorSet(address indexed account, address indexed operator, uint256 expiry);

    error NotOperator();
    error ZeroAmount();

    constructor(MockUSDT _underlying) {
        underlying = _underlying;
    }

    /// @notice Shield plain mUSDT into encrypted cmUSDT balance.
    function wrap(uint64 amount) external {
        if (amount == 0) revert ZeroAmount();
        underlying.transferFrom(msg.sender, address(this), amount);
        euint64 enc = FHE.asEuint64(amount);
        _balances[msg.sender] = _addTo(_balances[msg.sender], enc);
        FHE.allowThis(_balances[msg.sender]);
        FHE.allow(_balances[msg.sender], msg.sender);
        emit Wrapped(msg.sender, amount);
    }

    /// @notice Authorize an operator (e.g. an auction contract) to move your
    ///         confidential balance until `expiry` (unix timestamp), ERC-7984 style.
    function setOperator(address operator, uint256 expiry) external {
        _operatorExpiry[msg.sender][operator] = expiry;
        emit OperatorSet(msg.sender, operator, expiry);
    }

    function isOperator(address account, address operator) public view returns (bool) {
        return _operatorExpiry[account][operator] > block.timestamp;
    }

    function confidentialBalanceOf(address account) external view returns (euint64) {
        return _balances[account];
    }

    /// @notice Transfer an encrypted amount. If the balance is insufficient the
    ///         transferred amount is silently 0 (branchless, no revert on an
    ///         encrypted condition) and the actual amount is returned.
    function confidentialTransfer(address to, externalEuint64 encryptedAmount, bytes calldata inputProof)
        external
        returns (euint64 transferred)
    {
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        return _transfer(msg.sender, to, amount);
    }

    /// @notice Operator transfer of an already-encrypted amount handle. The
    ///         caller must have ACL access to `amount` and grant it to this
    ///         contract (FHE.allow(amount, address(this))) before calling.
    function confidentialTransferFrom(address from, address to, euint64 amount)
        external
        returns (euint64 transferred)
    {
        if (msg.sender != from && !isOperator(from, msg.sender)) revert NotOperator();
        return _transfer(from, to, amount);
    }

    function _transfer(address from, address to, euint64 amount) internal returns (euint64 transferred) {
        euint64 fromBalance = _balances[from];
        if (!FHE.isInitialized(fromBalance)) {
            fromBalance = FHE.asEuint64(0);
        }
        ebool enough = FHE.le(amount, fromBalance);
        transferred = FHE.select(enough, amount, FHE.asEuint64(0));

        _balances[from] = FHE.sub(fromBalance, transferred);
        FHE.allowThis(_balances[from]);
        FHE.allow(_balances[from], from);

        _balances[to] = _addTo(_balances[to], transferred);
        FHE.allowThis(_balances[to]);
        FHE.allow(_balances[to], to);

        FHE.allowThis(transferred);
        FHE.allow(transferred, msg.sender);
        FHE.allow(transferred, from);
        FHE.allow(transferred, to);

        emit ConfidentialTransfer(from, to, transferred);
    }

    function _addTo(euint64 current, euint64 delta) internal returns (euint64) {
        if (!FHE.isInitialized(current)) return delta;
        return FHE.add(current, delta);
    }
}
