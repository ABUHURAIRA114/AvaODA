// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../libraries/Rlp.sol";

contract RlpHarness {
    function encodeEip1559Unsigned(
        uint64 chainId,
        uint64 nonce,
        uint256 maxPriorityFee,
        uint256 maxFee,
        uint64 gasLimit,
        address to,
        uint256 value,
        bytes calldata data
    ) external pure returns (bytes memory) {
        return
            Rlp.encodeEip1559Unsigned(
                chainId,
                nonce,
                maxPriorityFee,
                maxFee,
                gasLimit,
                to,
                value,
                data
            );
    }

    function encodeUint(uint256 v) external pure returns (bytes memory) {
        return Rlp.encodeUint(v);
    }

    function encodeBytes(bytes calldata b) external pure returns (bytes memory) {
        return Rlp.encodeBytes(b);
    }
}
