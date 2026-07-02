// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {StacoRouter} from "../src/StacoRouter.sol";

interface IStacoFactoryLike {
    function pairCodeHash() external pure returns (bytes32);
    function getPair(address, address) external view returns (address);
    function createPair(address, address) external returns (address);
    function setFeeToSetter(address) external;
    function feeToSetter() external view returns (address);
}

/// @dev Arbitrum-stack precompile. On Orbit chains (like Robinhood Chain)
/// `block.number` returns an L1 estimate; ArbSys gives the true L2 block.
interface IArbSys {
    function arbBlockNumber() external view returns (uint256);
}

/// @notice StacoDEX deployment for Robinhood Chain.
///
/// Required env:
///   PRIVATE_KEY          deployer key (holds ETH on Robinhood Chain)
///   FEE_COLLECTOR        address receiving the 25 bps swap fee
///   WETH_ADDRESS         canonical WETH on the target chain
///
/// Optional env:
///   FEE_BPS              default 25 (max 100)
///   USDG_ADDRESS         if set, creates the WETH/USDG probe pair and self-verifies CREATE2 derivation
///   UNIV2_FACTORY        Uniswap V2 factory on Robinhood Chain (register as venue 1)
///   UNIV2_INIT_CODE_HASH Uniswap V2 pair init code hash (canonical: 0x96e8ac42...48845f — VERIFY on-chain first)
///   UNIV2_PROBE_TOKEN_A  existing Uniswap pair token A (probe check, strongly recommended)
///   UNIV2_PROBE_TOKEN_B  existing Uniswap pair token B
contract Deploy is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address feeCollector = vm.envAddress("FEE_COLLECTOR");
        address weth = vm.envAddress("WETH_ADDRESS");
        uint16 feeBps = uint16(vm.envOr("FEE_BPS", uint256(25)));

        console2.log("Deployer:      ", deployer);
        console2.log("Fee collector: ", feeCollector);
        console2.log("WETH:          ", weth);
        console2.log("Fee (bps):     ", feeBps);
        console2.log("Chain id:      ", block.chainid);

        vm.startBroadcast(pk);

        // 1. Factory (feeToSetter = deployer; rotate later if desired)
        address factory = deployCode("src/StacoFactory.sol:StacoFactory", abi.encode(deployer));
        console2.log("StacoFactory:   ", factory);

        // 2. Init code hash — read from the factory itself so it can never drift from the deployed bytecode.
        bytes32 initCodeHash = IStacoFactoryLike(factory).pairCodeHash();
        console2.log("PairInitHash:");
        console2.logBytes32(initCodeHash);

        // 3. Router
        StacoRouter router = new StacoRouter(factory, initCodeHash, weth, feeCollector, feeBps);
        console2.log("StacoRouter:    ", address(router));

        // 4. Optional probe pair: WETH/USDG — proves CREATE2 derivation matches the live factory.
        address usdg = vm.envOr("USDG_ADDRESS", address(0));
        address probePair = address(0);
        if (usdg != address(0)) {
            probePair = IStacoFactoryLike(factory).createPair(weth, usdg);
            require(router.pairFor(0, weth, usdg) == probePair, "SELF-CHECK FAILED: pairFor != factory pair");
            console2.log("Probe pair OK: ", probePair);
        }

        // 5. Optional: register Uniswap V2 on Robinhood Chain as venue 1.
        address uniFactory = vm.envOr("UNIV2_FACTORY", address(0));
        if (uniFactory != address(0)) {
            bytes32 uniHash = vm.envBytes32("UNIV2_INIT_CODE_HASH");
            address probeA = vm.envOr("UNIV2_PROBE_TOKEN_A", address(0));
            address probeB = vm.envOr("UNIV2_PROBE_TOKEN_B", address(0));
            router.setVenue(1, uniFactory, uniHash, probeA, probeB);
            console2.log("Venue 1 (UniV2):", uniFactory);
        }

        vm.stopBroadcast();

        // 6. Write deployment record.
        string memory json = "deployment";
        vm.serializeUint(json, "chainId", block.chainid);
        // True L2 block for the indexer's scan start. On Arbitrum-stack
        // chains ArbSys (0x64) has code and returns the L2 block; on local
        // chains it's codeless (Foundry hard-fails calls to codeless
        // addresses, so guard with code.length rather than try/catch) and
        // block.number is already correct.
        uint256 l2Block = block.number;
        if (address(0x64).code.length > 0) {
            l2Block = IArbSys(address(0x64)).arbBlockNumber();
        }
        vm.serializeUint(json, "block", l2Block);
        vm.serializeAddress(json, "deployer", deployer);
        vm.serializeAddress(json, "stacoFactory", factory);
        vm.serializeAddress(json, "stacoRouter", address(router));
        vm.serializeBytes32(json, "pairInitCodeHash", initCodeHash);
        vm.serializeAddress(json, "weth", weth);
        vm.serializeAddress(json, "feeCollector", feeCollector);
        vm.serializeUint(json, "feeBps", feeBps);
        string memory out = vm.serializeAddress(json, "probePair", probePair);
        vm.writeJson(out, string.concat("./deployments/", vm.toString(block.chainid), ".json"));

        console2.log("\nWrote deployments/%s.json", vm.toString(block.chainid));
        console2.log("NEXT: verify contracts on Blockscout (see DEPLOY.md), then wire apps/web/.env");
    }
}
