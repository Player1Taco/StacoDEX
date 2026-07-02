// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {StacoRouter, IV2Pair, IV2Factory} from "../src/StacoRouter.sol";
import {MockERC20, MockWETH, MockFeeOnTransferToken} from "./mocks/Mocks.sol";

interface IStacoFactoryLike {
    function pairCodeHash() external pure returns (bytes32);
    function getPair(address, address) external view returns (address);
    function createPair(address, address) external returns (address);
    function feeToSetter() external view returns (address);
    function setFeeTo(address) external;
}

contract StacoDEXTest is Test {
    IStacoFactoryLike factory;
    StacoRouter router;
    MockWETH weth;
    MockERC20 tokenA;
    MockERC20 tokenB;
    MockERC20 tokenC;
    MockFeeOnTransferToken fot;

    address feeCollector = makeAddr("feeCollector");
    address alice = makeAddr("alice");
    bytes32 initHash;

    uint16 constant FEE_BPS = 25;
    uint256 constant BPS = 10_000;

    receive() external payable {}

    function setUp() public {
        weth = new MockWETH();
        tokenA = new MockERC20("Token A", "AAA");
        tokenB = new MockERC20("Token B", "BBB");
        tokenC = new MockERC20("Token C", "CCC");
        fot = new MockFeeOnTransferToken();

        factory = IStacoFactoryLike(deployCode("src/StacoFactory.sol:StacoFactory", abi.encode(address(this))));
        initHash = factory.pairCodeHash();
        router = new StacoRouter(address(factory), initHash, address(weth), feeCollector, FEE_BPS);

        // seed balances
        tokenA.mint(address(this), 10_000_000e18);
        tokenB.mint(address(this), 10_000_000e18);
        tokenC.mint(address(this), 10_000_000e18);
        fot.mint(address(this), 10_000_000e18);
        vm.deal(address(this), 5_000 ether);

        tokenA.approve(address(router), type(uint256).max);
        tokenB.approve(address(router), type(uint256).max);
        tokenC.approve(address(router), type(uint256).max);
        fot.approve(address(router), type(uint256).max);

        // pools: A/B, B/C, WETH/A, FOT/B — all 1,000,000 : 1,000,000 (WETH pool 1,000 ETH : 1,000,000 A)
        router.addLiquidity(address(tokenA), address(tokenB), 1_000_000e18, 1_000_000e18, 0, 0, address(this), block.timestamp);
        router.addLiquidity(address(tokenB), address(tokenC), 1_000_000e18, 1_000_000e18, 0, 0, address(this), block.timestamp);
        router.addLiquidityETH{value: 1_000 ether}(address(tokenA), 1_000_000e18, 0, 0, address(this), block.timestamp);
        router.addLiquidity(address(fot), address(tokenB), 1_000_000e18, 1_000_000e18, 0, 0, address(this), block.timestamp);
    }

    // ───────────────────────────────────────────── derivation & liquidity ───

    function test_pairForMatchesFactory() public view {
        address computed = router.pairFor(0, address(tokenA), address(tokenB));
        address stored = factory.getPair(address(tokenA), address(tokenB));
        assertEq(computed, stored, "CREATE2 derivation must match factory");
    }

    function test_addLiquidity_mintsLP() public view {
        address pair = factory.getPair(address(tokenA), address(tokenB));
        assertGt(MockERC20(pair).balanceOf(address(this)), 0);
    }

    function test_removeLiquidity_returnsBoth() public {
        address pair = factory.getPair(address(tokenA), address(tokenB));
        uint256 lp = MockERC20(pair).balanceOf(address(this));
        MockERC20(pair).approve(address(router), type(uint256).max);
        uint256 aBefore = tokenA.balanceOf(address(this));
        uint256 bBefore = tokenB.balanceOf(address(this));
        (uint256 amtA, uint256 amtB) =
            router.removeLiquidity(address(tokenA), address(tokenB), lp / 2, 0, 0, address(this), block.timestamp);
        assertEq(tokenA.balanceOf(address(this)), aBefore + amtA);
        assertEq(tokenB.balanceOf(address(this)), bBefore + amtB);
        assertGt(amtA, 0);
        assertGt(amtB, 0);
    }

    // ───────────────────────────────────────────────── exact-in swaps ──────

    function test_swapExactTokensForTokens_takesExactly25bps() public {
        uint256 amountIn = 10_000e18;
        uint256 expectedFee = (amountIn * FEE_BPS) / BPS; // 25e18
        address[] memory path = _path(address(tokenA), address(tokenB));

        (uint256 quotedFee, uint256[] memory quoted) = router.quoteExactIn(0, amountIn, path);
        assertEq(quotedFee, expectedFee);

        uint256 collectorBefore = tokenA.balanceOf(feeCollector);
        uint256 outBefore = tokenB.balanceOf(alice);

        uint256[] memory amounts =
            router.swapExactTokensForTokens(amountIn, 0, path, alice, block.timestamp, 0);

        assertEq(tokenA.balanceOf(feeCollector) - collectorBefore, expectedFee, "collector must receive exactly 25 bps");
        assertEq(amounts[0], amountIn - expectedFee, "pool receives net input");
        assertEq(tokenB.balanceOf(alice) - outBefore, amounts[1], "recipient receives quoted output");
        assertEq(amounts[1], quoted[1], "on-chain quote matches execution");
    }

    function test_swapEmitsSwapWithFee() public {
        uint256 amountIn = 1_000e18;
        uint256 fee = (amountIn * FEE_BPS) / BPS;
        address[] memory path = _path(address(tokenA), address(tokenB));
        uint256[] memory expected = router.getAmountsOut(0, amountIn - fee, path);

        vm.expectEmit(true, true, true, true, address(router));
        emit StacoRouter.SwapWithFee(
            address(this), address(tokenA), address(tokenB), alice, 0, amountIn, expected[1], fee
        );
        router.swapExactTokensForTokens(amountIn, 0, path, alice, block.timestamp, 0);
    }

    function test_swapExactETHForTokens_feeInETH() public {
        uint256 amountIn = 10 ether;
        uint256 expectedFee = (amountIn * FEE_BPS) / BPS;
        address[] memory path = _path(address(weth), address(tokenA));

        uint256 collectorBefore = feeCollector.balance;
        uint256[] memory amounts =
            router.swapExactETHForTokens{value: amountIn}(0, path, alice, block.timestamp, 0);

        assertEq(feeCollector.balance - collectorBefore, expectedFee, "collector receives ETH fee");
        assertEq(amounts[0], amountIn - expectedFee);
        assertEq(tokenA.balanceOf(alice), amounts[1]);
    }

    function test_swapExactTokensForETH() public {
        uint256 amountIn = 10_000e18;
        uint256 expectedFee = (amountIn * FEE_BPS) / BPS;
        address[] memory path = _path(address(tokenA), address(weth));

        uint256 aliceBefore = alice.balance;
        uint256 collectorBefore = tokenA.balanceOf(feeCollector);
        uint256[] memory amounts =
            router.swapExactTokensForETH(amountIn, 0, path, alice, block.timestamp, 0);

        assertEq(tokenA.balanceOf(feeCollector) - collectorBefore, expectedFee, "fee in input token");
        assertEq(alice.balance - aliceBefore, amounts[1], "alice receives unwrapped ETH");
    }

    function test_multiHop_AtoC() public {
        uint256 amountIn = 5_000e18;
        address[] memory path = new address[](3);
        path[0] = address(tokenA);
        path[1] = address(tokenB);
        path[2] = address(tokenC);

        uint256[] memory amounts = router.swapExactTokensForTokens(amountIn, 0, path, alice, block.timestamp, 0);
        assertEq(tokenC.balanceOf(alice), amounts[2]);
        assertGt(amounts[2], 0);
    }

    // ───────────────────────────────────────────────── exact-out swaps ─────

    function test_swapTokensForExactTokens_grossMath() public {
        uint256 amountOut = 1_000e18;
        address[] memory path = _path(address(tokenA), address(tokenB));

        (uint256 gross, uint256 fee, uint256[] memory q) = router.quoteExactOut(0, amountOut, path);
        assertEq(gross, q[0] + fee, "gross = net + fee");
        // fee ratio check: fee/gross ≈ 25 bps (rounding can only favor >= net delivery)
        assertGe(gross - fee, q[0]);

        uint256 balBefore = tokenA.balanceOf(address(this));
        uint256 collectorBefore = tokenA.balanceOf(feeCollector);

        router.swapTokensForExactTokens(amountOut, gross, path, alice, block.timestamp, 0);

        assertEq(balBefore - tokenA.balanceOf(address(this)), gross, "user pays exactly quoted gross");
        assertEq(tokenA.balanceOf(feeCollector) - collectorBefore, fee);
        assertEq(tokenB.balanceOf(alice), amountOut, "exact output delivered");
    }

    function test_swapTokensForExactTokens_revertsOverMax() public {
        uint256 amountOut = 1_000e18;
        address[] memory path = _path(address(tokenA), address(tokenB));
        (uint256 gross,,) = router.quoteExactOut(0, amountOut, path);
        vm.expectRevert(bytes("StacoRouter: EXCESSIVE_INPUT_AMOUNT"));
        router.swapTokensForExactTokens(amountOut, gross - 1, path, alice, block.timestamp, 0);
    }

    function test_swapETHForExactTokens_refundsExcess() public {
        uint256 amountOut = 1_000e18;
        address[] memory path = _path(address(weth), address(tokenA));
        (uint256 gross, uint256 fee,) = router.quoteExactOut(0, amountOut, path);

        uint256 sent = gross + 1 ether; // deliberate overpay
        uint256 balBefore = address(this).balance;
        uint256 collectorBefore = feeCollector.balance;

        router.swapETHForExactTokens{value: sent}(amountOut, path, alice, block.timestamp, 0);

        assertEq(balBefore - address(this).balance, gross, "excess ETH refunded");
        assertEq(feeCollector.balance - collectorBefore, fee);
        assertEq(tokenA.balanceOf(alice), amountOut);
        assertEq(address(router).balance, 0, "router holds no ETH");
    }

    function test_swapTokensForExactETH() public {
        uint256 amountOut = 1 ether;
        address[] memory path = _path(address(tokenA), address(weth));
        (uint256 gross,,) = router.quoteExactOut(0, amountOut, path);
        uint256 aliceBefore = alice.balance;
        router.swapTokensForExactETH(amountOut, gross, path, alice, block.timestamp, 0);
        assertEq(alice.balance - aliceBefore, amountOut);
    }

    // ─────────────────────────────────────────── fee-on-transfer tokens ────

    function test_FOT_swapExactTokensForTokensSupporting() public {
        uint256 amountIn = 10_000e18;
        uint256 routerFee = (amountIn * FEE_BPS) / BPS;
        address[] memory path = _path(address(fot), address(tokenB));

        uint256 collectorBefore = fot.balanceOf(feeCollector);
        uint256 outBefore = tokenB.balanceOf(alice);

        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            amountIn, 0, path, alice, block.timestamp, 0
        );

        // collector receives fee minus the token's own 2% transfer tax
        assertEq(fot.balanceOf(feeCollector) - collectorBefore, routerFee - (routerFee * 200) / BPS);
        assertGt(tokenB.balanceOf(alice) - outBefore, 0, "output delivered despite transfer tax");
    }

    function test_FOT_swapExactTokensForETHSupporting() public {
        // pool FOT/WETH
        fot.mint(address(this), 2_000_000e18);
        router.addLiquidityETH{value: 500 ether}(address(fot), 500_000e18, 0, 0, address(this), block.timestamp);
        address[] memory path = _path(address(fot), address(weth));
        uint256 aliceBefore = alice.balance;
        router.swapExactTokensForETHSupportingFeeOnTransferTokens(10_000e18, 0, path, alice, block.timestamp, 0);
        assertGt(alice.balance, aliceBefore);
    }

    // ────────────────────────────────────────────────── venue routing ──────

    function test_secondVenue_registrationAndSwap() public {
        // Deploy a second factory to stand in for "Uniswap V2 on Robinhood Chain"
        IStacoFactoryLike uni = IStacoFactoryLike(deployCode("src/StacoFactory.sol:StacoFactory", abi.encode(address(this))));
        address pair = uni.createPair(address(tokenA), address(tokenB));
        // seed with a DIFFERENT ratio: 1,000,000 A : 2,000,000 B (B is cheap here)
        tokenA.mint(pair, 1_000_000e18);
        tokenB.mint(pair, 2_000_000e18);
        IV2Pair(pair).mint(address(this));

        // probe-verified registration
        router.setVenue(1, address(uni), uni.pairCodeHash(), address(tokenA), address(tokenB));

        address[] memory path = _path(address(tokenA), address(tokenB));
        uint256 amountIn = 10_000e18;
        uint256 net = amountIn - (amountIn * FEE_BPS) / BPS;
        uint256[] memory outStaco = router.getAmountsOut(0, net, path);
        uint256[] memory outUni = router.getAmountsOut(1, net, path);
        assertGt(outUni[1], outStaco[1], "venue 1 quotes better for A->B");

        uint256 before = tokenB.balanceOf(alice);
        router.swapExactTokensForTokens(amountIn, outUni[1], path, alice, block.timestamp, 1);
        assertEq(tokenB.balanceOf(alice) - before, outUni[1], "executed on venue 1");
    }

    function test_setVenue_probeMismatchReverts() public {
        IStacoFactoryLike uni = IStacoFactoryLike(deployCode("src/StacoFactory.sol:StacoFactory", abi.encode(address(this))));
        uni.createPair(address(tokenA), address(tokenB));
        vm.expectRevert(bytes("StacoRouter: INIT_CODE_HASH_MISMATCH"));
        router.setVenue(1, address(uni), bytes32(uint256(0xdead)), address(tokenA), address(tokenB));
    }

    function test_unknownVenueReverts() public {
        address[] memory path = _path(address(tokenA), address(tokenB));
        vm.expectRevert(bytes("StacoRouter: UNKNOWN_VENUE"));
        router.swapExactTokensForTokens(1e18, 0, path, alice, block.timestamp, 7);
    }

    // ─────────────────────────────────────────────────── governance ────────

    function test_feeCapEnforced() public {
        vm.expectRevert(bytes("StacoRouter: FEE_TOO_HIGH"));
        router.setFeeBps(101);
        vm.expectRevert(bytes("StacoRouter: FEE_TOO_HIGH"));
        new StacoRouter(address(factory), initHash, address(weth), feeCollector, 101);
    }

    function test_zeroFeeWorks() public {
        router.setFeeBps(0);
        address[] memory path = _path(address(tokenA), address(tokenB));
        uint256 collectorBefore = tokenA.balanceOf(feeCollector);
        router.swapExactTokensForTokens(1_000e18, 0, path, alice, block.timestamp, 0);
        assertEq(tokenA.balanceOf(feeCollector), collectorBefore, "no fee taken at 0 bps");
    }

    function test_onlyOwnerGuards() public {
        vm.startPrank(alice);
        vm.expectRevert(bytes("StacoRouter: NOT_OWNER"));
        router.setFeeBps(10);
        vm.expectRevert(bytes("StacoRouter: NOT_OWNER"));
        router.setFeeCollector(alice);
        vm.expectRevert(bytes("StacoRouter: NOT_OWNER"));
        router.setVenue(2, address(1), bytes32(0), address(0), address(0));
        vm.stopPrank();
    }

    function test_twoStepOwnership() public {
        router.transferOwnership(alice);
        assertEq(router.owner(), address(this), "no change until accepted");
        vm.prank(alice);
        router.acceptOwnership();
        assertEq(router.owner(), alice);
    }

    function test_cannotOverrideStacoVenue() public {
        vm.expectRevert(bytes("StacoRouter: CANNOT_OVERRIDE_STACO"));
        router.setVenue(0, address(1), bytes32(0), address(0), address(0));
    }

    function test_deadlineExpiredReverts() public {
        address[] memory path = _path(address(tokenA), address(tokenB));
        vm.expectRevert(bytes("StacoRouter: EXPIRED"));
        router.swapExactTokensForTokens(1e18, 0, path, alice, block.timestamp - 1, 0);
    }

    function test_slippageReverts() public {
        address[] memory path = _path(address(tokenA), address(tokenB));
        vm.expectRevert(bytes("StacoRouter: INSUFFICIENT_OUTPUT_AMOUNT"));
        router.swapExactTokensForTokens(1_000e18, type(uint256).max, path, alice, block.timestamp, 0);
    }

    // fuzz: fee never exceeds cap ratio and pool always receives amountIn - fee
    function testFuzz_feeAccounting(uint96 rawIn) public {
        uint256 amountIn = bound(uint256(rawIn), 1e6, 100_000e18);
        address[] memory path = _path(address(tokenA), address(tokenB));
        uint256 fee = (amountIn * FEE_BPS) / BPS;
        uint256 collectorBefore = tokenA.balanceOf(feeCollector);
        uint256[] memory amounts = router.swapExactTokensForTokens(amountIn, 0, path, alice, block.timestamp, 0);
        assertEq(tokenA.balanceOf(feeCollector) - collectorBefore, fee);
        assertEq(amounts[0] + fee, amountIn);
        assertLe(fee * BPS, amountIn * router.MAX_FEE_BPS());
    }

    // ────────────────────────────────────────────────────── helpers ────────

    function _path(address a, address b) internal pure returns (address[] memory p) {
        p = new address[](2);
        p[0] = a;
        p[1] = b;
    }
}
