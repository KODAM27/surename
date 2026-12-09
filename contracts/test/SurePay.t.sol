// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {PayeeRegistry} from "../src/PayeeRegistry.sol";
import {SurePay} from "../src/SurePay.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";
import {Signing} from "./Signing.sol";

/// @notice Test-only tUSD8 stand-in WITH EIP-2612 permit (the kit's MockUSD8
///         only implements EIP-3009). Used solely to exercise SurePay's
///         `fundWithPermit` path; the real tUSD8 has both EIP-3009 and permit.
contract PermitUSD8 is ERC20, ERC20Permit {
    constructor() ERC20("tUSD8", "tUSD8") ERC20Permit("tUSD8") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    // solhint-disable-next-line func-name-mixedcase
    function DOMAIN_SEPARATOR() external view override returns (bytes32) {
        return _domainSeparatorV4();
    }
}

/// @notice Unit tests for SurePay (SureName), mirroring design.md section 3:
///         full request cycle, refund after expiry, cancel, and all rejections.
/// @dev DRAFT — written 6 Dec 2026, NOT run in this research run. Run with
///      `forge test` from `contracts/` in the main session.
contract SurePayTest is Test {
    PayeeRegistry registry;
    MockUSD8 token;
    SurePay surePay;
    PermitUSD8 permitToken;
    SurePay surePayPermit;

    address payee = makeAddr("payee");
    address payer;
    uint256 payerPk;

    uint256 constant AMOUNT = 25_000_000; // 25 tUSD8, 6 decimals
    string constant PAYEE_NAME = "Sari Wulandari";
    string constant PAYEE_HANDLE = "sari";

    bytes32 constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");

    function setUp() public {
        (payer, payerPk) = makeAddrAndKey("payer");
        registry = new PayeeRegistry();
        token = new MockUSD8();
        surePay = new SurePay(token, registry);
        permitToken = new PermitUSD8();
        surePayPermit = new SurePay(permitToken, registry);

        vm.prank(payee);
        registry.register(PAYEE_NAME, PAYEE_HANDLE);
        token.mint(payer, 1_000_000_000);
        permitToken.mint(payer, 1_000_000_000);
    }

    // ---------- helpers ----------

    function _createRequest(uint256 amount, bytes32 salt, uint64 expiresAt) internal returns (bytes32) {
        vm.prank(payee);
        return surePay.createRequest(payer, amount, salt, expiresAt);
    }

    function _signAuth(bytes32 requestId, uint256 value) internal view returns (uint8 v, bytes32 r, bytes32 s) {
        return Signing.signReceive(
            vm,
            payerPk,
            token.DOMAIN_SEPARATOR(),
            Signing.Auth({
                from: payer,
                to: address(surePay),
                value: value,
                validAfter: 0,
                validBefore: block.timestamp + 1 days,
                nonce: surePay.authorizationNonce(requestId)
            })
        );
    }

    function _fund(bytes32 requestId) internal {
        (uint8 v, bytes32 r, bytes32 s) = _signAuth(requestId, AMOUNT);
        surePay.fundWithAuthorization(requestId, 0, block.timestamp + 1 days, v, r, s);
    }

    // ---------- createRequest ----------

    function test_createRequest_recordsFieldsAndId() public {
        uint64 expiresAt = uint64(block.timestamp + 1 hours);
        vm.expectEmit(true, true, true, true, address(surePay));
        bytes32 expectedId = keccak256(abi.encode(address(surePay), payee, payer, AMOUNT, bytes32("salt-1")));
        emit SurePay.RequestCreated(expectedId, payee, payer, AMOUNT, expiresAt);

        bytes32 requestId = _createRequest(AMOUNT, bytes32("salt-1"), expiresAt);
        assertEq(requestId, expectedId);

        SurePay.PaymentRequest memory req = surePay.requestOf(requestId);
        assertEq(req.payee, payee);
        assertEq(req.payer, payer);
        assertEq(req.amount, AMOUNT);
        assertEq(req.expiresAt, expiresAt);
        assertTrue(req.status == SurePay.Status.Pending);
        assertEq(req.confirmedNameHash, bytes32(0));
    }

    function test_createRequest_sameParamsSameIdDifferentSaltDiffers() public {
        uint64 expiresAt = uint64(block.timestamp + 1 hours);
        bytes32 a = _createRequest(AMOUNT, bytes32("a"), expiresAt);
        bytes32 b = _createRequest(AMOUNT, bytes32("b"), expiresAt);
        assertTrue(a != b);
        // Same params again would collide with the first request (see duplicate test).
        assertEq(a, keccak256(abi.encode(address(surePay), payee, payer, AMOUNT, bytes32("a"))));
    }

    function test_createRequest_revertsWhenPayeeUnregistered() public {
        address stranger = makeAddr("stranger");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(SurePay.PayeeNotRegistered.selector, stranger));
        surePay.createRequest(payer, AMOUNT, bytes32("x"), uint64(block.timestamp + 1 hours));
    }

    function test_createRequest_revertsOnZeroAmount() public {
        vm.prank(payee);
        vm.expectRevert(SurePay.ZeroAmount.selector);
        surePay.createRequest(payer, 0, bytes32("x"), uint64(block.timestamp + 1 hours));
    }

    function test_createRequest_revertsOnZeroPayer() public {
        vm.prank(payee);
        vm.expectRevert(SurePay.ZeroAddress.selector);
        surePay.createRequest(address(0), AMOUNT, bytes32("x"), uint64(block.timestamp + 1 hours));
    }

    function test_createRequest_revertsOnPastExpiry() public {
        bytes32 id = keccak256(abi.encode(address(surePay), payee, payer, AMOUNT, bytes32("x")));
        vm.prank(payee);
        vm.expectRevert(abi.encodeWithSelector(SurePay.RequestExpired.selector, id));
        surePay.createRequest(payer, AMOUNT, bytes32("x"), uint64(block.timestamp - 1));
    }

    function test_createRequest_revertsOnDuplicate() public {
        uint64 expiresAt = uint64(block.timestamp + 1 hours);
        bytes32 id = _createRequest(AMOUNT, bytes32("dup"), expiresAt);
        vm.prank(payee);
        vm.expectRevert(abi.encodeWithSelector(SurePay.RequestAlreadyExists.selector, id));
        surePay.createRequest(payer, AMOUNT, bytes32("dup"), expiresAt);
    }

    // ---------- fundWithAuthorization + claim ----------

    function test_fundThenClaim_fullCycle() public {
        uint64 expiresAt = uint64(block.timestamp + 1 hours);
        bytes32 requestId = _createRequest(AMOUNT, bytes32("cycle"), expiresAt);

        vm.expectEmit(true, false, false, true, address(surePay));
        emit SurePay.RequestFunded(requestId, keccak256(bytes(PAYEE_NAME)));
        _fund(requestId);

        SurePay.PaymentRequest memory req = surePay.requestOf(requestId);
        assertTrue(req.status == SurePay.Status.Funded);
        assertEq(req.confirmedNameHash, keccak256(bytes(PAYEE_NAME)));
        assertEq(token.balanceOf(address(surePay)), AMOUNT);
        assertEq(token.balanceOf(payer), 1_000_000_000 - AMOUNT);

        vm.expectEmit(true, false, false, false, address(surePay));
        emit SurePay.RequestClaimed(requestId);
        vm.prank(payee);
        surePay.claim(requestId);

        assertTrue(surePay.requestOf(requestId).status == SurePay.Status.Claimed);
        assertEq(token.balanceOf(payee), AMOUNT);
        assertEq(token.balanceOf(address(surePay)), 0);
    }

    function test_fund_revertsOnDoubleFund() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("double"), uint64(block.timestamp + 1 hours));
        _fund(requestId);
        (uint8 v, bytes32 r, bytes32 s) = _signAuth(requestId, AMOUNT);
        vm.expectRevert(abi.encodeWithSelector(SurePay.RequestNotPending.selector, requestId));
        surePay.fundWithAuthorization(requestId, 0, block.timestamp + 1 days, v, r, s);
    }

    function test_fund_revertsOnWrongNonceSignature() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("wrong-nonce"), uint64(block.timestamp + 1 hours));
        bytes32 otherId = _createRequest(AMOUNT, bytes32("other"), uint64(block.timestamp + 1 hours));
        // Sign with the OTHER request's nonce: the token must reject the signature.
        (uint8 v, bytes32 r, bytes32 s) = Signing.signReceive(
            vm,
            payerPk,
            token.DOMAIN_SEPARATOR(),
            Signing.Auth({
                from: payer,
                to: address(surePay),
                value: AMOUNT,
                validAfter: 0,
                validBefore: block.timestamp + 1 days,
                nonce: surePay.authorizationNonce(otherId)
            })
        );
        vm.expectRevert(MockUSD8.InvalidSignature.selector);
        surePay.fundWithAuthorization(requestId, 0, block.timestamp + 1 days, v, r, s);
    }

    function test_fund_revertsAfterExpiry() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("late"), uint64(block.timestamp + 1 hours));
        vm.warp(block.timestamp + 2 hours);
        (uint8 v, bytes32 r, bytes32 s) = _signAuth(requestId, AMOUNT);
        vm.expectRevert(abi.encodeWithSelector(SurePay.RequestExpired.selector, requestId));
        surePay.fundWithAuthorization(requestId, 0, block.timestamp + 1 days, v, r, s);
    }

    function test_fund_revertsWhenPayeeReleased() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("released"), uint64(block.timestamp + 1 hours));
        vm.prank(payee);
        registry.release();
        (uint8 v, bytes32 r, bytes32 s) = _signAuth(requestId, AMOUNT);
        vm.expectRevert(abi.encodeWithSelector(SurePay.EmptyRegisteredName.selector, payee));
        surePay.fundWithAuthorization(requestId, 0, block.timestamp + 1 days, v, r, s);
    }

    function test_fund_revertsOnUnknownRequest() public {
        bytes32 ghost = keccak256("no-such-request");
        (uint8 v, bytes32 r, bytes32 s) = _signAuth(ghost, AMOUNT);
        vm.expectRevert(abi.encodeWithSelector(SurePay.RequestNotFound.selector, ghost));
        surePay.fundWithAuthorization(ghost, 0, block.timestamp + 1 days, v, r, s);
    }

    // ---------- fundWithPermit ----------

    function test_fundWithPermit_thenClaim() public {
        uint64 expiresAt = uint64(block.timestamp + 1 hours);
        vm.prank(payee);
        bytes32 requestId = surePayPermit.createRequest(payer, AMOUNT, bytes32("permit-1"), expiresAt);

        uint256 deadline = block.timestamp + 1 days;
        bytes32 structHash = keccak256(
            abi.encode(PERMIT_TYPEHASH, payer, address(surePayPermit), AMOUNT, permitToken.nonces(payer), deadline)
        );
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", permitToken.DOMAIN_SEPARATOR(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(payerPk, digest);

        surePayPermit.fundWithPermit(requestId, deadline, v, r, s);
        assertTrue(surePayPermit.requestOf(requestId).status == SurePay.Status.Funded);
        assertEq(permitToken.balanceOf(address(surePayPermit)), AMOUNT);

        vm.prank(payee);
        surePayPermit.claim(requestId);
        assertEq(permitToken.balanceOf(payee), AMOUNT);
    }

    // ---------- claim rejections ----------

    function test_claim_revertsForNonPayee() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("claim-x"), uint64(block.timestamp + 1 hours));
        _fund(requestId);
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(SurePay.NotPayee.selector, payer));
        surePay.claim(requestId);
    }

    function test_claim_revertsBeforeFunding() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("claim-y"), uint64(block.timestamp + 1 hours));
        vm.prank(payee);
        vm.expectRevert(abi.encodeWithSelector(SurePay.RequestNotFunded.selector, requestId));
        surePay.claim(requestId);
    }

    function test_claim_revertsOnDoubleClaim() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("claim-z"), uint64(block.timestamp + 1 hours));
        _fund(requestId);
        vm.prank(payee);
        surePay.claim(requestId);
        vm.prank(payee);
        vm.expectRevert(abi.encodeWithSelector(SurePay.RequestNotFunded.selector, requestId));
        surePay.claim(requestId);
    }

    // ---------- refund ----------

    function test_refund_afterExpiry_returnsToPayer() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("refund-1"), uint64(block.timestamp + 1 hours));
        _fund(requestId);
        vm.warp(block.timestamp + 2 hours);

        vm.expectEmit(true, false, false, false, address(surePay));
        emit SurePay.RequestRefunded(requestId);
        vm.prank(payer);
        surePay.refund(requestId);

        assertTrue(surePay.requestOf(requestId).status == SurePay.Status.Refunded);
        assertEq(token.balanceOf(payer), 1_000_000_000);
        assertEq(token.balanceOf(address(surePay)), 0);
    }

    function test_refund_revertsBeforeExpiry() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("refund-2"), uint64(block.timestamp + 1 hours));
        _fund(requestId);
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(SurePay.RequestNotExpired.selector, requestId));
        surePay.refund(requestId);
    }

    function test_refund_revertsForNonPayer() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("refund-3"), uint64(block.timestamp + 1 hours));
        _fund(requestId);
        vm.warp(block.timestamp + 2 hours);
        vm.prank(payee);
        vm.expectRevert(abi.encodeWithSelector(SurePay.NotPayer.selector, payee));
        surePay.refund(requestId);
    }

    // ---------- cancel ----------

    function test_cancel_byPayerWhilePending() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("cancel-1"), uint64(block.timestamp + 1 hours));
        vm.expectEmit(true, false, false, false, address(surePay));
        emit SurePay.RequestCancelled(requestId);
        vm.prank(payer);
        surePay.cancel(requestId);
        assertTrue(surePay.requestOf(requestId).status == SurePay.Status.Cancelled);
    }

    function test_cancel_byPayeeWhilePending() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("cancel-2"), uint64(block.timestamp + 1 hours));
        vm.prank(payee);
        surePay.cancel(requestId);
        assertTrue(surePay.requestOf(requestId).status == SurePay.Status.Cancelled);
    }

    function test_cancel_revertsForThirdParty() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("cancel-3"), uint64(block.timestamp + 1 hours));
        address stranger = makeAddr("stranger");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(SurePay.NotPayeeOrPayer.selector, stranger));
        surePay.cancel(requestId);
    }

    function test_cancel_revertsAfterFunding() public {
        bytes32 requestId = _createRequest(AMOUNT, bytes32("cancel-4"), uint64(block.timestamp + 1 hours));
        _fund(requestId);
        vm.prank(payee);
        vm.expectRevert(abi.encodeWithSelector(SurePay.RequestNotPending.selector, requestId));
        surePay.cancel(requestId);
    }

    // ---------- reads ----------

    function test_authorizationNonce_isDeterministicAndRequestSpecific() public {
        bytes32 a = _createRequest(AMOUNT, bytes32("nonce-a"), uint64(block.timestamp + 1 hours));
        bytes32 b = _createRequest(AMOUNT, bytes32("nonce-b"), uint64(block.timestamp + 1 hours));
        assertEq(surePay.authorizationNonce(a), keccak256(abi.encode(address(surePay), a)));
        assertTrue(surePay.authorizationNonce(a) != surePay.authorizationNonce(b));
    }

    function test_requestOf_unknownIdIsEmpty() public view {
        SurePay.PaymentRequest memory req = surePay.requestOf(keccak256("ghost"));
        assertEq(req.payee, address(0));
        assertEq(req.amount, 0);
        assertTrue(req.status == SurePay.Status.Pending);
    }
}
