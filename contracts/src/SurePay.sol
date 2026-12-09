// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PayeeRegistry} from "./PayeeRegistry.sol";

/// @notice EIP-3009 (USDC-style) signed transfers. tUSD8 on Aevum implements this.
interface IERC3009 {
    function receiveWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;
}

/// @title SurePay
/// @notice Escrowed payment requests with Confirmation of Payee for SureName
///         (Aevum Builder Challenge #1). A registered payee creates a request;
///         the payer funds it (gasless via EIP-3009, or via EIP-2612 permit)
///         only after the payee's registered name is recorded on-chain; the
///         payee then claims it, or the payer refunds it after expiry.
/// @dev DRAFT — written 6 Dec 2026 from `~/workspace/aevum/design.md` (section 2).
///      NOT compiled or tested in this research run: `forge build` / `forge test`
///      must be run by the main session (toolchain already verified 4 Dec 2026:
///      starter-kit build passed, unit tests 11/11, fork tests vs real tUSD8 3/3;
///      PayeeRegistry verified 23/23 on 5 Dec 2026). Drop-in: place next to
///      `PayeeRegistry.sol` in `contracts/src/`; foundry.toml (solc 0.8.24,
///      evm shanghai, OZ v5.1.0) needs no change. Status flow:
///      Pending -> Funded -> Claimed, Funded -> Refunded, Pending -> Cancelled.
contract SurePay is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        Pending,
        Funded,
        Claimed,
        Refunded,
        Cancelled
    }

    struct PaymentRequest {
        address payee;
        address payer;
        uint256 amount;
        uint64 expiresAt;
        Status status;
        /// @dev keccak256 of the payee's registered display name at funding time:
        ///      on-chain proof the payer funded after seeing that exact name.
        bytes32 confirmedNameHash;
    }

    IERC20 public immutable token;
    PayeeRegistry public immutable registry;

    mapping(bytes32 requestId => PaymentRequest) private _requests;

    event RequestCreated(bytes32 indexed requestId, address indexed payee, address indexed payer, uint256 amount, uint64 expiresAt);
    event RequestFunded(bytes32 indexed requestId, bytes32 confirmedNameHash);
    event RequestClaimed(bytes32 indexed requestId);
    event RequestRefunded(bytes32 indexed requestId);
    event RequestCancelled(bytes32 indexed requestId);

    error PayeeNotRegistered(address payee);
    error ZeroAmount();
    error ZeroAddress();
    error RequestAlreadyExists(bytes32 requestId);
    error RequestNotFound(bytes32 requestId);
    error RequestNotPending(bytes32 requestId);
    error RequestNotFunded(bytes32 requestId);
    error RequestExpired(bytes32 requestId);
    error RequestNotExpired(bytes32 requestId);
    error NotPayee(address caller);
    error NotPayer(address caller);
    error NotPayeeOrPayer(address caller);
    error EmptyRegisteredName(address payee);

    constructor(IERC20 token_, PayeeRegistry registry_) {
        if (address(token_) == address(0) || address(registry_) == address(0)) revert ZeroAddress();
        token = token_;
        registry = registry_;
    }

    /// @notice Create a payment request. Caller is the payee and must already be
    ///         registered in `PayeeRegistry`. The id binds this contract, payee,
    ///         payer, amount and salt, so it cannot be front-run or re-used.
    function createRequest(address payer, uint256 amount, bytes32 salt, uint64 expiresAt)
        external
        returns (bytes32 requestId)
    {
        if (!registry.isRegistered(msg.sender)) revert PayeeNotRegistered(msg.sender);
        if (payer == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        requestId = keccak256(abi.encode(address(this), msg.sender, payer, amount, salt));
        if (expiresAt <= block.timestamp) revert RequestExpired(requestId);
        if (_requests[requestId].payee != address(0)) revert RequestAlreadyExists(requestId);
        _requests[requestId] = PaymentRequest({
            payee: msg.sender,
            payer: payer,
            amount: amount,
            expiresAt: expiresAt,
            status: Status.Pending,
            confirmedNameHash: bytes32(0)
        });
        emit RequestCreated(requestId, msg.sender, payer, amount, expiresAt);
    }

    /// @notice The EIP-3009 nonce the payer must sign to fund `requestId`.
    /// @dev Ties the signature to this request, so a relayer cannot reuse it
    ///      to fund a different request.
    function authorizationNonce(bytes32 requestId) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), requestId));
    }

    /// @notice Fund a request gaslessly: the payer signed an EIP-3009
    ///         `ReceiveWithAuthorization` off-chain; anyone (our UI relayer)
    ///         may submit it. The payer needs no tQDAY.
    /// @dev Records the payee's currently registered name hash first, then
    ///      pulls the funds into escrow. The token call can only move funds
    ///      to this contract (it is the `to` of the signed message), so the
    ///      signature cannot be hijacked into a plain transfer.
    function fundWithAuthorization(
        bytes32 requestId,
        uint256 validAfter,
        uint256 validBefore,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant {
        PaymentRequest storage req = _fundable(requestId);
        IERC3009(address(token)).receiveWithAuthorization(
            req.payer, address(this), req.amount, validAfter, validBefore, authorizationNonce(requestId), v, r, s
        );
    }

    /// @notice Alternative funding path (EIP-2612 permit + transferFrom) for
    ///         payers/wallets without EIP-3009 signing. Same status and
    ///         name-recording rules as `fundWithAuthorization`.
    function fundWithPermit(bytes32 requestId, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
        external
        nonReentrant
    {
        PaymentRequest storage req = _fundable(requestId);
        IERC20Permit(address(token)).permit(req.payer, address(this), req.amount, deadline, v, r, s);
        token.safeTransferFrom(req.payer, address(this), req.amount);
    }

    /// @notice Claim a funded request. Only the payee; moves the full escrowed
    ///         amount to the payee.
    function claim(bytes32 requestId) external nonReentrant {
        PaymentRequest storage req = _requests[requestId];
        if (req.payee == address(0)) revert RequestNotFound(requestId);
        if (msg.sender != req.payee) revert NotPayee(msg.sender);
        if (req.status != Status.Funded) revert RequestNotFunded(requestId);
        req.status = Status.Claimed;
        token.safeTransfer(req.payee, req.amount);
        emit RequestClaimed(requestId);
    }

    /// @notice Refund a funded request after expiry. Only the payer; moves the
    ///         full escrowed amount back to the payer.
    function refund(bytes32 requestId) external nonReentrant {
        PaymentRequest storage req = _requests[requestId];
        if (req.payee == address(0)) revert RequestNotFound(requestId);
        if (msg.sender != req.payer) revert NotPayer(msg.sender);
        if (req.status != Status.Funded) revert RequestNotFunded(requestId);
        if (block.timestamp <= req.expiresAt) revert RequestNotExpired(requestId);
        req.status = Status.Refunded;
        token.safeTransfer(req.payer, req.amount);
        emit RequestRefunded(requestId);
    }

    /// @notice Cancel an unfunded request. Payee or payer, only while Pending.
    function cancel(bytes32 requestId) external {
        PaymentRequest storage req = _requests[requestId];
        if (req.payee == address(0)) revert RequestNotFound(requestId);
        if (msg.sender != req.payee && msg.sender != req.payer) revert NotPayeeOrPayer(msg.sender);
        if (req.status != Status.Pending) revert RequestNotPending(requestId);
        req.status = Status.Cancelled;
        emit RequestCancelled(requestId);
    }

    /// @notice Full request state for the UI / receipts.
    function requestOf(bytes32 requestId) external view returns (PaymentRequest memory) {
        return _requests[requestId];
    }

    /// @dev Shared funding pre-checks: request exists, still Pending, not
    ///      expired, and the payee still has a registered name. Records the
    ///      confirmed name hash and flips status to Funded BEFORE the external
    ///      token call (checks-effects-interactions); a reverting token call
    ///      rolls the whole transaction back.
    function _fundable(bytes32 requestId) private returns (PaymentRequest storage req) {
        req = _requests[requestId];
        if (req.payee == address(0)) revert RequestNotFound(requestId);
        if (req.status != Status.Pending) revert RequestNotPending(requestId);
        if (block.timestamp > req.expiresAt) revert RequestExpired(requestId);
        string memory name = registry.nameOf(req.payee);
        if (bytes(name).length == 0) revert EmptyRegisteredName(req.payee);
        req.confirmedNameHash = keccak256(bytes(name));
        req.status = Status.Funded;
        emit RequestFunded(requestId, req.confirmedNameHash);
    }
}
