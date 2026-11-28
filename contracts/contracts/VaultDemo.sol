// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "./SodaSigner.sol";

/**
 * @title VaultDemo
 * @notice Showcase contract that owns a derived address and enforces immutable spending policy
 *         on Avalanche before any destination-chain signature is ever requested or created.
 */
contract VaultDemo is Ownable {
    SodaSigner public immutable soda;
    address public immutable allowedRecipient;
    uint256 public immutable maxPerRequest;
    uint64 public immutable cooldown;

    uint64 public lastRequestAt;

    event VaultPayRequested(
        uint256 indexed requestId,
        address indexed recipient,
        uint256 amount
    );

    constructor(
        address _soda,
        address _owner,
        address _allowedRecipient,
        uint256 _maxPerRequest,
        uint64 _cooldown
    ) Ownable(_owner) {
        require(_soda != address(0), "invalid soda");
        require(_allowedRecipient != address(0), "invalid recipient");
        soda = SodaSigner(_soda);
        allowedRecipient = _allowedRecipient;
        maxPerRequest = _maxPerRequest;
        cooldown = _cooldown;
    }

    receive() external payable {}

    function vaultAddress(bytes32 path) external view returns (address) {
        return soda.deriveAddress(address(this), path);
    }

    function pay(
        address recipient,
        uint256 amount,
        uint64 destChainId,
        uint64 gasLimit,
        uint256 maxFeePerGas,
        uint256 maxPriorityFeePerGas
    ) external onlyOwner returns (uint256 id) {
        require(recipient == allowedRecipient, "recipient not allowed");
        require(amount <= maxPerRequest, "over per-request cap");
        require(
            lastRequestAt == 0 || block.timestamp >= lastRequestAt + cooldown,
            "cooldown active"
        );

        uint256 reqFee = soda.fee();
        require(address(this).balance >= reqFee, "insufficient vault balance");

        lastRequestAt = uint64(block.timestamp);

        id = soda.requestSignature{value: reqFee}(
            bytes32(0),
            SodaSigner.TxParams({
                destChainId: destChainId,
                to: recipient,
                value: amount,
                data: "",
                gasLimit: gasLimit,
                maxFeePerGas: maxFeePerGas,
                maxPriorityFeePerGas: maxPriorityFeePerGas
            }),
            900
        );

        emit VaultPayRequested(id, recipient, amount);
    }

    function reclaim(uint256 id) external onlyOwner {
        soda.reclaimFee(id);
    }
}
