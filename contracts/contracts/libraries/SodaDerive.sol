// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title SodaDerive
 * @notice Deterministic EVM address derivation on-chain using the ecrecover precompile.
 * @dev ecrecover is used as an elliptic-curve point addition trick to compute P + t*G
 *      without implementing secp256k1 point multiplication in Solidity:
 *      Given group public key P = (px, parity) and scalar tweak t:
 *      Setting r = px, s = px, v = 27 + parity, and h = (N - (t * px mod N)) mod N,
 *      ecrecover(h, v, r, s) computes Q = r^-1 * (s*R - h*G) = P + t*G and returns address(Q).
 */
library SodaDerive {
    uint256 internal constant N =
        0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;

    function derive(
        uint256 px,
        uint8 parity,
        uint256 t
    ) internal pure returns (address) {
        require(px > 0 && px < N, "SodaDerive: invalid px");
        require(parity == 0 || parity == 1, "SodaDerive: invalid parity");
        uint256 th = t % N;
        require(th != 0, "SodaDerive: zero tweak");

        uint256 m = mulmod(th, px, N);
        uint256 h = m == 0 ? 0 : N - m;
        address a = ecrecover(bytes32(h), 27 + parity, bytes32(px), bytes32(px));
        require(a != address(0), "SodaDerive: ecrecover failed");
        return a;
    }
}
