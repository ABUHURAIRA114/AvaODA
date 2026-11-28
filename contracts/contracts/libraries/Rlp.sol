// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title Rlp
 * @notice Minimal RLP encoder and EIP-1559 unsigned transaction builder.
 */
library Rlp {
    function _toMinimalBigEndian(uint256 v) private pure returns (bytes memory out) {
        if (v == 0) {
            return new bytes(0);
        }
        uint256 temp = v;
        uint256 len = 0;
        while (temp != 0) {
            len++;
            temp >>= 8;
        }
        out = new bytes(len);
        for (uint256 i = len; i > 0; i--) {
            out[i - 1] = bytes1(uint8(v & 0xff));
            v >>= 8;
        }
    }

    function _encodeLength(uint256 len, uint8 offset) private pure returns (bytes memory) {
        if (len <= 55) {
            bytes memory out = new bytes(1);
            out[0] = bytes1(offset + uint8(len));
            return out;
        }
        bytes memory lenBytes = _toMinimalBigEndian(len);
        bytes memory out = new bytes(1 + lenBytes.length);
        out[0] = bytes1(offset + 55 + uint8(lenBytes.length));
        for (uint256 i = 0; i < lenBytes.length; i++) {
            out[1 + i] = lenBytes[i];
        }
        return out;
    }

    function encodeUint(uint256 v) internal pure returns (bytes memory) {
        if (v == 0) {
            return hex"80";
        }
        bytes memory raw = _toMinimalBigEndian(v);
        if (raw.length == 1 && uint8(raw[0]) < 0x80) {
            return raw;
        }
        return bytes.concat(_encodeLength(raw.length, 0x80), raw);
    }

    function encodeBytes(bytes memory b) internal pure returns (bytes memory) {
        if (b.length == 1 && uint8(b[0]) < 0x80) {
            return b;
        }
        return bytes.concat(_encodeLength(b.length, 0x80), b);
    }

    function encodeAddress(address a) internal pure returns (bytes memory) {
        return bytes.concat(hex"94", abi.encodePacked(a));
    }

    function encodeList(bytes[] memory items) internal pure returns (bytes memory) {
        uint256 totalLen = 0;
        for (uint256 i = 0; i < items.length; i++) {
            totalLen += items[i].length;
        }
        bytes memory prefix = _encodeLength(totalLen, 0xc0);
        bytes memory out = new bytes(prefix.length + totalLen);

        uint256 cursor = 0;
        for (uint256 i = 0; i < prefix.length; i++) {
            out[cursor++] = prefix[i];
        }
        for (uint256 i = 0; i < items.length; i++) {
            bytes memory item = items[i];
            for (uint256 j = 0; j < item.length; j++) {
                out[cursor++] = item[j];
            }
        }
        return out;
    }

    /**
     * @notice Encodes an unsigned EIP-1559 (type 2) transaction:
     *         0x02 || rlp([chainId, nonce, maxPriorityFeePerGas, maxFeePerGas, gasLimit, to, value, data, []])
     */
    function encodeEip1559Unsigned(
        uint64 chainId,
        uint64 nonce,
        uint256 maxPriorityFee,
        uint256 maxFee,
        uint64 gasLimit,
        address to,
        uint256 value,
        bytes memory data
    ) internal pure returns (bytes memory) {
        bytes[] memory items = new bytes[](9);
        items[0] = encodeUint(chainId);
        items[1] = encodeUint(nonce);
        items[2] = encodeUint(maxPriorityFee);
        items[3] = encodeUint(maxFee);
        items[4] = encodeUint(gasLimit);
        items[5] = encodeAddress(to);
        items[6] = encodeUint(value);
        items[7] = encodeBytes(data);
        items[8] = hex"c0"; // empty accessList
        return bytes.concat(hex"02", encodeList(items));
    }
}
