// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {PayeeRegistry} from "../src/PayeeRegistry.sol";

/// @notice Unit tests for PayeeRegistry (SureName), mirroring the design doc's
///         register / update / release / CoP-read behaviour.
/// @dev DRAFT — written 5 Dec 2026, NOT run in this research run. Run with
///      `forge test` from the scaffolded project root in the main session.
contract PayeeRegistryTest is Test {
    PayeeRegistry registry;

    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    string constant ALICE_NAME = "Sari Wulandari";
    string constant ALICE_HANDLE = "sari";

    function setUp() public {
        registry = new PayeeRegistry();
    }

    function _registerAlice() internal {
        vm.prank(alice);
        registry.register(ALICE_NAME, ALICE_HANDLE);
    }

    // ---------- register ----------

    function test_register_recordsNameAndHandle() public {
        vm.expectEmit(true, false, false, true, address(registry));
        emit PayeeRegistry.PayeeRegistered(alice, ALICE_HANDLE);
        _registerAlice();

        assertTrue(registry.isRegistered(alice));
        assertEq(registry.nameOf(alice), ALICE_NAME);
        assertEq(registry.handleOf(alice), ALICE_HANDLE);
        assertEq(registry.addressOfHandle(ALICE_HANDLE), alice);
        assertTrue(registry.nameMatches(alice, ALICE_NAME));
        assertFalse(registry.nameMatches(alice, "Orang Lain"));
    }

    function test_register_revertsOnDuplicateHandle() public {
        _registerAlice();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PayeeRegistry.HandleTaken.selector, ALICE_HANDLE));
        registry.register("Bob Lain", ALICE_HANDLE);
    }

    function test_register_revertsWhenAlreadyRegistered() public {
        _registerAlice();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PayeeRegistry.AlreadyRegistered.selector, alice));
        registry.register("Nama Baru", "nama_baru");
    }

    function test_register_revertsOnShortHandle() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PayeeRegistry.InvalidHandle.selector, "ab"));
        registry.register(ALICE_NAME, "ab");
    }

    function test_register_revertsOnLongHandle() public {
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(PayeeRegistry.InvalidHandle.selector, "abcdefghijklmnopqrstuvwxy")
        );
        registry.register(ALICE_NAME, "abcdefghijklmnopqrstuvwxy"); // 25 chars
    }

    function test_register_revertsOnInvalidHandleChars() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PayeeRegistry.InvalidHandle.selector, "Sari-1"));
        registry.register(ALICE_NAME, "Sari-1"); // uppercase + dash
    }

    function test_register_revertsOnEmptyDisplayName() public {
        vm.prank(alice);
        vm.expectRevert(PayeeRegistry.InvalidDisplayName.selector);
        registry.register("", ALICE_HANDLE);
    }

    function test_unregisteredReadsAreEmpty() public view {
        assertFalse(registry.isRegistered(alice));
        assertEq(registry.nameOf(alice), "");
        assertEq(registry.handleOf(alice), "");
        assertEq(registry.addressOfHandle(ALICE_HANDLE), address(0));
        assertFalse(registry.nameMatches(alice, ""));
        assertFalse(registry.nameMatches(alice, ALICE_NAME));
    }

    // ---------- updateDisplayName ----------

    function test_updateDisplayName_keepsHandle() public {
        _registerAlice();
        vm.prank(alice);
        vm.expectEmit(true, false, false, false, address(registry));
        emit PayeeRegistry.PayeeNameUpdated(alice);
        registry.updateDisplayName("Sari W.");

        assertEq(registry.nameOf(alice), "Sari W.");
        assertEq(registry.handleOf(alice), ALICE_HANDLE);
        assertTrue(registry.nameMatches(alice, "Sari W."));
        assertFalse(registry.nameMatches(alice, ALICE_NAME));
    }

    function test_updateDisplayName_revertsWhenUnregistered() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PayeeRegistry.NotRegistered.selector, alice));
        registry.updateDisplayName("Siapa Pun");
    }

    // ---------- release ----------

    function test_release_freesHandleForReuse() public {
        _registerAlice();
        vm.prank(alice);
        vm.expectEmit(true, false, false, false, address(registry));
        emit PayeeRegistry.PayeeReleased(alice);
        registry.release();

        assertFalse(registry.isRegistered(alice));
        assertEq(registry.nameOf(alice), "");
        assertEq(registry.addressOfHandle(ALICE_HANDLE), address(0));

        // Bob can now take the freed handle; Alice can re-register with a new one.
        vm.prank(bob);
        registry.register("Bob", ALICE_HANDLE);
        assertEq(registry.addressOfHandle(ALICE_HANDLE), bob);

        vm.prank(alice);
        registry.register("Sari Baru", "sari_baru");
        assertTrue(registry.isRegistered(alice));
    }

    function test_release_revertsWhenUnregistered() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PayeeRegistry.NotRegistered.selector, alice));
        registry.release();
    }
}
