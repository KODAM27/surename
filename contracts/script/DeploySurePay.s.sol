// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PayeeRegistry} from "../src/PayeeRegistry.sol";
import {SurePay} from "../src/SurePay.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";

/// @notice Deploys PayeeRegistry + SurePay. Fork/anvil only (chain 440050 / 31337).
///   - Fork Aevum: uses the real tUSD8.
///   - Anvil: deploys MockUSD8 first and mints 1,000 to the deployer.
contract DeploySurePay is Script {
    address constant AEVUM_TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;
    uint256 constant ANVIL_CHAIN = 31337;
    uint256 constant FORK_CHAIN = 440050;

    function run() external returns (PayeeRegistry registry, SurePay surePay, address token) {
        require(block.chainid == ANVIL_CHAIN || block.chainid == FORK_CHAIN,
            "DeploySurePay: local fork/anvil only");
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        if (AEVUM_TUSD8.code.length > 0) {
            token = AEVUM_TUSD8;
        } else {
            MockUSD8 mock = new MockUSD8();
            mock.mint(deployer, 1_000e6);
            token = address(mock);
        }
        registry = new PayeeRegistry();
        surePay = new SurePay(IERC20(token), registry);
        vm.stopBroadcast();
        console.log("chainId ", block.chainid);
        console.log("token   ", token);
        console.log("Registry", address(registry));
        console.log("SurePay ", address(surePay));
    }
}
