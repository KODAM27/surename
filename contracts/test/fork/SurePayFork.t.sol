// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PayeeRegistry} from "../../src/PayeeRegistry.sol";
import {SurePay} from "../../src/SurePay.sol";
import {Signing} from "../Signing.sol";

interface ITUSD8Fork is IERC20 {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function authorizationState(address, bytes32) external view returns (bool);
    function nonces(address) external view returns (uint256);
}

/// @notice Runs SurePay + PayeeRegistry against the REAL tUSD8 on a local fork
///         of Aevum testnet (chain 44005). No funds needed: `deal` writes a
///         balance into the fork only. This is the 7 Dec 2026 "fork test"
///         step from the Aevum checklist — the existing fork file only covers
///         the starter-kit Checkout, not SureName's own contracts.
///         Run with: forge test --match-path 'test/fork/*' --fork-url aevum --evm-version shanghai
///         (RPC POST to rpc-test.qday.info is denied in background-preparation
///         runs, so this file was compile-checked only there; run the fork
///         command from the main session.)
contract SurePayForkTest is Test {
    ITUSD8Fork constant TUSD8 = ITUSD8Fork(0x456569838f1d43009A91ebA4263147Afd7233483);

    PayeeRegistry registry;
    SurePay surePay;

    address payee = makeAddr("payee");
    address payer;
    uint256 payerPk;

    uint256 constant AMOUNT = 25_000_000; // 25 tUSD8, 6 decimals
    string constant PAYEE_NAME = "Sari Wulandari";
    string constant PAYEE_HANDLE = "sari";

    bytes32 constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");

    function setUp() public {
        assertEq(block.chainid, 44005, "run with --fork-url aevum");
        (payer, payerPk) = makeAddrAndKey("payer");
        registry = new PayeeRegistry();
        surePay = new SurePay(TUSD8, registry);
        vm.prank(payee);
        registry.register(PAYEE_NAME, PAYEE_HANDLE);
        deal(address(TUSD8), payer, 1_000_000_000);
    }

    function _createRequest(uint64 expiresAt) internal returns (bytes32) {
        vm.prank(payee);
        return surePay.createRequest(payer, AMOUNT, bytes32("fork-salt-1"), expiresAt);
    }

    function _signAuth(bytes32 requestId, uint256 validBefore)
        internal
        view
        returns (uint8 v, bytes32 r, bytes32 s)
    {
        return Signing.signReceive(
            vm,
            payerPk,
            TUSD8.DOMAIN_SEPARATOR(),
            Signing.Auth({
                from: payer,
                to: address(surePay),
                value: AMOUNT,
                validAfter: 0,
                validBefore: validBefore,
                nonce: surePay.authorizationNonce(requestId)
            })
        );
    }

    /// @notice Full happy path on real tUSD8: register -> request -> gasless
    ///         EIP-3009 fund (submitted by a relayer, not the payer) -> claim.
    ///         Also proves the name the payer saw is recorded on-chain.
    function test_fork_fullCycleEIP3009_thenClaim() public {
        uint64 expiresAt = uint64(block.timestamp + 1 hours);
        uint256 validBefore = block.timestamp + 1 days;
        bytes32 requestId = _createRequest(expiresAt);

        (uint8 v, bytes32 r, bytes32 s) = _signAuth(requestId, validBefore);
        vm.prank(makeAddr("relayer"));
        surePay.fundWithAuthorization(requestId, 0, validBefore, v, r, s);

        SurePay.PaymentRequest memory req = surePay.requestOf(requestId);
        assertTrue(req.status == SurePay.Status.Funded);
        assertEq(req.confirmedNameHash, keccak256(bytes(PAYEE_NAME)));
        assertEq(TUSD8.balanceOf(address(surePay)), AMOUNT);
        assertTrue(TUSD8.authorizationState(payer, surePay.authorizationNonce(requestId)));

        vm.prank(payee);
        surePay.claim(requestId);
        assertEq(TUSD8.balanceOf(payee), AMOUNT);
        assertEq(TUSD8.balanceOf(address(surePay)), 0);
    }

    /// @notice Alternative funding path on real tUSD8: EIP-2612 permit, then
    ///         claim. Fails loudly if the real token's permit differs from
    ///         the design assumption (name "tUSD8", version "2", nonces()).
    function test_fork_fullCyclePermit_thenClaim() public {
        uint64 expiresAt = uint64(block.timestamp + 1 hours);
        bytes32 requestId = _createRequest(expiresAt);
        uint256 deadline = block.timestamp + 1 days;

        bytes32 structHash = keccak256(
            abi.encode(PERMIT_TYPEHASH, payer, address(surePay), AMOUNT, TUSD8.nonces(payer), deadline)
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(
            payerPk, keccak256(abi.encodePacked("\x19\x01", TUSD8.DOMAIN_SEPARATOR(), structHash))
        );

        surePay.fundWithPermit(requestId, deadline, v, r, s);
        assertTrue(surePay.requestOf(requestId).status == SurePay.Status.Funded);
        assertEq(TUSD8.balanceOf(address(surePay)), AMOUNT);

        vm.prank(payee);
        surePay.claim(requestId);
        assertEq(TUSD8.balanceOf(payee), AMOUNT);
    }

    /// @notice Refund path on real tUSD8: fund, let the request expire, payer
    ///         gets the full escrow back.
    function test_fork_fundThenRefundAfterExpiry() public {
        uint64 expiresAt = uint64(block.timestamp + 1 hours);
        uint256 validBefore = block.timestamp + 1 days;
        bytes32 requestId = _createRequest(expiresAt);

        (uint8 v, bytes32 r, bytes32 s) = _signAuth(requestId, validBefore);
        surePay.fundWithAuthorization(requestId, 0, validBefore, v, r, s);

        vm.warp(expiresAt + 1);
        vm.prank(payer);
        surePay.refund(requestId);
        assertEq(TUSD8.balanceOf(payer), 1_000_000_000);
        assertTrue(surePay.requestOf(requestId).status == SurePay.Status.Refunded);
    }

    /// @notice Confirmation-of-Payee guard on real tUSD8: if the payee releases
    ///         their registration before funding, funding must revert instead
    ///         of locking money against an unverified name.
    function test_fork_fundRevertsWhenPayeeUnregistered() public {
        uint64 expiresAt = uint64(block.timestamp + 1 hours);
        bytes32 requestId = _createRequest(expiresAt);
        vm.prank(payee);
        registry.release();

        uint256 validBefore = block.timestamp + 1 days;
        (uint8 v, bytes32 r, bytes32 s) = _signAuth(requestId, validBefore);
        vm.expectRevert(abi.encodeWithSelector(SurePay.EmptyRegisteredName.selector, payee));
        surePay.fundWithAuthorization(requestId, 0, validBefore, v, r, s);
    }
}
