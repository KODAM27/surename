// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PayeeRegistry} from "../src/PayeeRegistry.sol";
import {SurePay} from "../src/SurePay.sol";

/// @notice Deploys PayeeRegistry + SurePay to the REAL Aevum testnet (chain 44005).
///   Uses the real tUSD8 (0x456569838f1d43009A91ebA4263147Afd7233483).
///   Run: forge script script/DeployTestnet.s.sol --rpc-url https://rpc-test.qday.info
///        --account aevum-deployer --legacy --broadcast
contract DeployTestnet is Script {
    address constant AEVUM_TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;
    uint256 constant AEVUM_TESTNET = 44005;

    function run() external returns (PayeeRegistry registry, SurePay surePay) {
        require(block.chainid == AEVUM_TESTNET, "DeployTestnet: Aevum testnet only");
        require(AEVUM_TUSD8.code.length > 0, "DeployTestnet: tUSD8 not deployed");
        vm.startBroadcast();
        registry = new PayeeRegistry();
        surePay = new SurePay(IERC20(AEVUM_TUSD8), registry);
        vm.stopBroadcast();
        console.log("chainId ", block.chainid);
        console.log("token   ", AEVUM_TUSD8);
        console.log("Registry", address(registry));
        console.log("SurePay ", address(surePay));
    }
}
