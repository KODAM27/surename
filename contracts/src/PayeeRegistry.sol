// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title PayeeRegistry
/// @notice On-chain payee-name registry for SureName (Aevum Builder Challenge #1).
///         One address maps to one display name + one globally unique handle.
///         This is the identity layer behind Confirmation of Payee: before money
///         moves, the payer reads `nameOf(payee)` and checks the registered name.
/// @dev DRAFT — written 5 Dec 2026 from `~/workspace/aevum/design.md` (section 1).
///      NOT compiled or tested in this research run: `forge build` / `forge test`
///      must be run by the main session (toolchain already verified 4 Dec 2026:
///      starter-kit build passed, unit tests 11/11, fork tests vs real tUSD8 3/3).
///      Drop-in: copy into the scaffolded project under `contracts/src/`, next to
///      the kit's `Checkout.sol` / `mocks/MockUSD8.sol`; foundry.toml (solc 0.8.24,
///      evm shanghai, OZ v5.1.0) needs no change. No admin/owner by design:
///      registration is self-service and permissionless, per the design doc.
contract PayeeRegistry {
    struct Payee {
        string displayName;
        string handle;
    }

    mapping(address account => Payee) private _payees;
    /// @dev Handle ownership keyed by keccak256(handle); address(0) means free.
    mapping(bytes32 handleHash => address owner) private _handleOwners;

    event PayeeRegistered(address indexed account, string handle);
    event PayeeNameUpdated(address indexed account);
    event PayeeReleased(address indexed account);

    error AlreadyRegistered(address account);
    error NotRegistered(address account);
    error HandleTaken(string handle);
    error InvalidHandle(string handle);
    error InvalidDisplayName();

    uint256 private constant MIN_HANDLE_LEN = 3;
    uint256 private constant MAX_HANDLE_LEN = 24;
    uint256 private constant MAX_NAME_LEN = 64;

    /// @notice Register `msg.sender` with a display name and a globally unique handle.
    /// @dev One address may hold only one active handle; release first to re-register.
    function register(string calldata displayName, string calldata handle) external {
        if (isRegistered(msg.sender)) revert AlreadyRegistered(msg.sender);
        _validateDisplayName(displayName);
        _validateHandle(handle);
        bytes32 handleHash = keccak256(bytes(handle));
        if (_handleOwners[handleHash] != address(0)) revert HandleTaken(handle);
        _payees[msg.sender] = Payee({displayName: displayName, handle: handle});
        _handleOwners[handleHash] = msg.sender;
        emit PayeeRegistered(msg.sender, handle);
    }

    /// @notice Change only the display name; the handle stays bound to the caller.
    function updateDisplayName(string calldata newName) external {
        if (!isRegistered(msg.sender)) revert NotRegistered(msg.sender);
        _validateDisplayName(newName);
        _payees[msg.sender].displayName = newName;
        emit PayeeNameUpdated(msg.sender);
    }

    /// @notice Release the caller's handle and name; the handle becomes free for reuse.
    function release() external {
        if (!isRegistered(msg.sender)) revert NotRegistered(msg.sender);
        bytes32 handleHash = keccak256(bytes(_payees[msg.sender].handle));
        delete _payees[msg.sender];
        delete _handleOwners[handleHash];
        emit PayeeReleased(msg.sender);
    }

    /// @notice The registered display name of `account` ("" when unregistered).
    /// @dev This is the core Confirmation-of-Payee read used by SurePay and the UI.
    function nameOf(address account) external view returns (string memory) {
        return _payees[account].displayName;
    }

    /// @notice The registered handle of `account` ("" when unregistered).
    function handleOf(address account) external view returns (string memory) {
        return _payees[account].handle;
    }

    /// @notice The address owning `handle` (address(0) when the handle is free).
    function addressOfHandle(string calldata handle) external view returns (address) {
        return _handleOwners[keccak256(bytes(handle))];
    }

    /// @notice True when `account` currently holds a registered name + handle.
    function isRegistered(address account) public view returns (bool) {
        return bytes(_payees[account].handle).length != 0;
    }

    /// @notice Exact name match for a registered account (false when unregistered,
    ///         so an empty expected name can never "match" an unregistered address).
    function nameMatches(address account, string calldata expectedName) external view returns (bool) {
        if (!isRegistered(account)) return false;
        return keccak256(bytes(_payees[account].displayName)) == keccak256(bytes(expectedName));
    }

    function _validateDisplayName(string calldata displayName) private pure {
        uint256 len = bytes(displayName).length;
        if (len == 0 || len > MAX_NAME_LEN) revert InvalidDisplayName();
    }

    function _validateHandle(string calldata handle) private pure {
        bytes memory h = bytes(handle);
        if (h.length < MIN_HANDLE_LEN || h.length > MAX_HANDLE_LEN) revert InvalidHandle(handle);
        for (uint256 i = 0; i < h.length; i++) {
            bytes1 c = h[i];
            bool ok = (c >= 0x61 && c <= 0x7A) // a-z
                || (c >= 0x30 && c <= 0x39) // 0-9
                || c == 0x5F; // _
            if (!ok) revert InvalidHandle(handle);
        }
    }
}
