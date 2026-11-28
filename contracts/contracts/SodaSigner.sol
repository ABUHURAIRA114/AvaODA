// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./libraries/SodaDerive.sol";
import "./libraries/Rlp.sol";

/**
 * @title SodaSigner
 * @notice Avalanche-hosted Derived Authority coordinator.
 *         Computes deterministic EVM addresses for any owner (EOA or contract),
 *         builds destination EIP-1559 transaction hashes on-chain, and verifies
 *         completed signatures via ecrecover before emitting SigCompleted.
 */
contract SodaSigner is Ownable, ReentrancyGuard {
    uint8 public constant STATUS_NONE = 0;
    uint8 public constant STATUS_PENDING = 1;
    uint8 public constant STATUS_COMPLETED = 2;
    uint8 public constant STATUS_RECLAIMED = 3;

    // secp256k1 N / 2 for EIP-2 canonical low-s enforcement
    uint256 internal constant HALF_N =
        0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    /// @notice Compressed group public key X coordinate and parity.
    /// @dev Immutable after deployment: rotating the group key changes every derived address
    ///      and would require a timelocked migration in production.
    uint256 public immutable groupPx;
    uint8 public immutable groupParity;

    uint256 public fee;
    uint256 public nextId;
    uint256 public lockedFees;

    struct ChainConfig {
        bool allowed;
        uint64 maxGasLimit;
        uint256 maxFeePerGasCap;
    }

    struct Request {
        address owner;
        address derived;
        uint64 destChainId;
        uint64 nonce;
        uint64 expiry;
        uint8 status;
        bytes32 txHash;
        uint256 fee;
    }

    struct TxParams {
        uint64 destChainId;
        address to;
        uint256 value;
        bytes data;
        uint64 gasLimit;
        uint256 maxFeePerGas;
        uint256 maxPriorityFeePerGas;
    }

    mapping(uint256 => Request) public requests;
    mapping(address => mapping(uint64 => uint64)) public nonces;
    mapping(uint64 => ChainConfig) public chains;
    mapping(address => uint256[]) private _ownerRequestIds;

    event SigRequested(
        uint256 indexed id,
        address indexed owner,
        address indexed derived,
        bytes32 path,
        uint64 destChainId,
        uint64 nonce,
        address to,
        uint256 value,
        bytes data,
        uint64 gasLimit,
        uint256 maxFeePerGas,
        uint256 maxPriorityFeePerGas,
        uint64 expiry,
        bytes32 txHash
    );

    event SigCompleted(
        uint256 indexed id,
        address indexed derived,
        uint8 yParity,
        bytes32 r,
        bytes32 s
    );

    event FeeReclaimed(uint256 indexed id, address indexed owner, uint256 amount);
    event NonceResynced(
        address indexed owner,
        address indexed derived,
        bytes32 path,
        uint64 destChainId,
        uint64 oldNonce,
        uint64 newNonce
    );
    event ChainUpdated(
        uint64 indexed chainId,
        bool allowed,
        uint64 maxGasLimit,
        uint256 maxFeePerGasCap
    );
    event FeeUpdated(uint256 newFee);

    constructor(
        uint256 _groupPx,
        uint8 _groupParity,
        uint256 _initialFee
    ) Ownable(msg.sender) {
        require(_groupPx > 0 && _groupPx < SodaDerive.N, "invalid groupPx");
        require(_groupParity == 0 || _groupParity == 1, "invalid parity");
        groupPx = _groupPx;
        groupParity = _groupParity;
        fee = _initialFee;
        nextId = 1;
    }

    function deriveAddress(
        address owner,
        bytes32 path
    ) public view returns (address) {
        uint256 t = uint256(
            keccak256(
                abi.encode(
                    "SODA-AVAX-v1",
                    block.chainid,
                    address(this),
                    owner,
                    path,
                    "evm"
                )
            )
        ) % SodaDerive.N;
        return SodaDerive.derive(groupPx, groupParity, t);
    }

    function requestSignature(
        bytes32 path,
        TxParams calldata p,
        uint64 ttl
    ) external payable returns (uint256 id) {
        require(msg.value >= fee, "insufficient fee");

        ChainConfig memory cfg = chains[p.destChainId];
        require(cfg.allowed, "chain not allowed");
        require(p.gasLimit > 0 && p.gasLimit <= cfg.maxGasLimit, "gasLimit out of bounds");
        require(p.maxFeePerGas <= cfg.maxFeePerGasCap, "maxFeePerGas over cap");
        require(p.maxPriorityFeePerGas <= p.maxFeePerGas, "priorityFee > maxFee");
        require(p.to != address(0), "zero recipient");
        require(p.data.length <= 1024, "data too long");
        require(ttl >= 60 && ttl <= 3600, "ttl out of range");

        address derived = deriveAddress(msg.sender, path);
        uint64 nonce = nonces[derived][p.destChainId]++;

        bytes memory raw = Rlp.encodeEip1559Unsigned(
            p.destChainId,
            nonce,
            p.maxPriorityFeePerGas,
            p.maxFeePerGas,
            p.gasLimit,
            p.to,
            p.value,
            p.data
        );
        bytes32 txHash = keccak256(raw);

        id = nextId++;
        uint64 expiry = uint64(block.timestamp) + ttl;

        requests[id] = Request({
            owner: msg.sender,
            derived: derived,
            destChainId: p.destChainId,
            nonce: nonce,
            expiry: expiry,
            status: STATUS_PENDING,
            txHash: txHash,
            fee: msg.value
        });
        lockedFees += msg.value;
        _ownerRequestIds[msg.sender].push(id);

        emit SigRequested(
            id,
            msg.sender,
            derived,
            path,
            p.destChainId,
            nonce,
            p.to,
            p.value,
            p.data,
            p.gasLimit,
            p.maxFeePerGas,
            p.maxPriorityFeePerGas,
            expiry,
            txHash
        );
    }

    function finalizeSignature(
        uint256 id,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        Request storage req = requests[id];
        require(req.status == STATUS_PENDING, "request not pending");
        require(block.timestamp <= req.expiry, "request expired");
        require(v == 27 || v == 28, "invalid v");
        require(r != bytes32(0) && s != bytes32(0), "zero r or s");
        require(uint256(s) <= HALF_N, "high-s signature");

        address signer = ecrecover(req.txHash, v, r, s);
        require(signer != address(0), "invalid signature");
        require(signer == req.derived, "signer mismatch");

        req.status = STATUS_COMPLETED;
        lockedFees -= req.fee;

        emit SigCompleted(id, req.derived, v - 27, r, s);
    }

    function reclaimFee(uint256 id) external nonReentrant {
        Request storage req = requests[id];
        require(req.owner == msg.sender, "not request owner");
        require(req.status == STATUS_PENDING, "request not pending");
        require(block.timestamp > req.expiry, "not expired yet");

        if (nonces[req.derived][req.destChainId] == req.nonce + 1) {
            nonces[req.derived][req.destChainId] = req.nonce;
        }

        uint256 refund = req.fee;
        req.status = STATUS_RECLAIMED;
        lockedFees -= refund;

        (bool ok, ) = payable(msg.sender).call{value: refund}("");
        require(ok, "refund failed");

        emit FeeReclaimed(id, msg.sender, refund);
    }

    function resyncNonce(
        bytes32 path,
        uint64 destChainId,
        uint64 newNonce
    ) external {
        address derived = deriveAddress(msg.sender, path);
        uint64 oldNonce = nonces[derived][destChainId];
        nonces[derived][destChainId] = newNonce;
        emit NonceResynced(msg.sender, derived, path, destChainId, oldNonce, newNonce);
    }

    function setChain(
        uint64 chainId,
        bool allowed,
        uint64 maxGasLimit,
        uint256 maxFeePerGasCap
    ) external onlyOwner {
        chains[chainId] = ChainConfig({
            allowed: allowed,
            maxGasLimit: maxGasLimit,
            maxFeePerGasCap: maxFeePerGasCap
        });
        emit ChainUpdated(chainId, allowed, maxGasLimit, maxFeePerGasCap);
    }

    function setFee(uint256 newFee) external onlyOwner {
        fee = newFee;
        emit FeeUpdated(newFee);
    }

    function withdrawFees(address to) external onlyOwner nonReentrant {
        require(to != address(0), "zero recipient");
        uint256 available = address(this).balance - lockedFees;
        require(available > 0, "no withdrawable fees");

        (bool ok, ) = payable(to).call{value: available}("");
        require(ok, "withdraw failed");
    }

    function getRequest(uint256 id) external view returns (Request memory) {
        return requests[id];
    }

    function getRequestsByOwner(address owner) external view returns (uint256[] memory) {
        return _ownerRequestIds[owner];
    }

    function getRecent(uint256 count) external view returns (Request[] memory) {
        uint256 total = nextId > 1 ? nextId - 1 : 0;
        uint256 len = count < total ? count : total;
        Request[] memory out = new Request[](len);
        for (uint256 i = 0; i < len; i++) {
            out[i] = requests[total - i];
        }
        return out;
    }
}
