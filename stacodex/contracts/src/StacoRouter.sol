// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.26;

/// ████████╗ █████╗  ██████╗ ██████╗ ███████╗██╗    ██╗ █████╗ ██████╗
/// ╚══██╔══╝██╔══██╗██╔════╝██╔═══██╗██╔════╝██║    ██║██╔══██╗██╔══██╗
///    ██║   ███████║██║     ██║   ██║███████╗██║ █╗ ██║███████║██████╔╝
///    ██║   ██╔══██║██║     ██║   ██║╚════██║██║███╗██║██╔══██║██╔═══╝
///    ██║   ██║  ██║╚██████╗╚██████╔╝███████║╚███╔███╔╝██║  ██║██║
///    ╚═╝   ╚═╝  ╚═╝ ╚═════╝ ╚═════╝ ╚══════╝ ╚══╝╚══╝ ╚═╝  ╚═╝╚═╝
///
/// @title  StacoRouter
/// @notice Uniswap V2-style swap + liquidity router for Robinhood Chain with a
///         protocol fee (default 25 bps) taken from the INPUT asset of every swap
///         and forwarded to `feeCollector`. Supports multiple V2-style liquidity
///         venues: venue 0 is the native StacoDEX factory; additional venues
///         (e.g. the canonical Uniswap V2 deployment on Robinhood Chain) can be
///         registered by the owner so the interface can "source directly to
///         Uniswap" liquidity through the same entrypoint.
///
/// @dev    Security properties:
///         - The router never custodies user funds between transactions.
///         - The owner can NEVER touch pool reserves or user balances.
///         - `feeBps` is hard-capped at MAX_FEE_BPS (1%). It can go down to 0.
///         - Liquidity management is fee-free and only targets the StacoDEX factory.
///         - Registered external venues must be canonical-V2-compatible
///           (0.30% pool fee, CREATE2 pair derivation) and can be probe-verified
///           against a live pair at registration time.
///
///         Derived from Uniswap V2 Periphery (GPL-3.0), rewritten for 0.8.x with
///         venue routing and input-side fee collection.

interface IERC20Minimal {
    function balanceOf(address) external view returns (uint256);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function approve(address spender, uint256 value) external returns (bool);
}

interface IWETH {
    function deposit() external payable;
    function withdraw(uint256) external;
    function transfer(address to, uint256 value) external returns (bool);
    function balanceOf(address) external view returns (uint256);
}

interface IV2Factory {
    function getPair(address tokenA, address tokenB) external view returns (address);
    function createPair(address tokenA, address tokenB) external returns (address);
}

interface IV2Pair {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast);
    function mint(address to) external returns (uint256 liquidity);
    function burn(address to) external returns (uint256 amount0, uint256 amount1);
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external;
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

library TransferHelper {
    function safeTransfer(address token, address to, uint256 value) internal {
        (bool success, bytes memory data) = token.call(abi.encodeWithSelector(IERC20Minimal.transfer.selector, to, value));
        require(success && (data.length == 0 || abi.decode(data, (bool))), "StacoRouter: TRANSFER_FAILED");
    }

    function safeTransferFrom(address token, address from, address to, uint256 value) internal {
        (bool success, bytes memory data) =
            token.call(abi.encodeWithSelector(IERC20Minimal.transferFrom.selector, from, to, value));
        require(success && (data.length == 0 || abi.decode(data, (bool))), "StacoRouter: TRANSFER_FROM_FAILED");
    }

    function safeTransferETH(address to, uint256 value) internal {
        (bool success,) = to.call{value: value}(new bytes(0));
        require(success, "StacoRouter: ETH_TRANSFER_FAILED");
    }
}

contract StacoRouter {
    // ─────────────────────────────────────────── constants & storage ────────

    uint256 private constant BPS_DENOMINATOR = 10_000;
    /// @notice Hard cap on the protocol fee: 100 bps = 1.00%. Immutable guarantee to users.
    uint256 public constant MAX_FEE_BPS = 100;
    /// @notice Venue id of the native StacoDEX factory.
    uint16 public constant VENUE_STACO = 0;

    struct Venue {
        address factory;
        bytes32 initCodeHash; // keccak256 of the venue's pair creation code (CREATE2 derivation)
    }

    address public immutable WETH;
    address public owner;
    address public pendingOwner;
    address public feeCollector;
    uint16 public feeBps;

    mapping(uint16 => Venue) public venues;

    uint256 private _entered = 1;

    // ─────────────────────────────────────────────────────── events ─────────

    event SwapWithFee(
        address indexed sender,
        address indexed tokenIn,
        address indexed tokenOut,
        address recipient,
        uint16 venueId,
        uint256 amountIn, // total input paid by user, fee included
        uint256 amountOut, // output delivered to recipient
        uint256 feeAmount // portion of amountIn sent to feeCollector (in input asset)
    );
    event VenueSet(uint16 indexed venueId, address factory, bytes32 initCodeHash);
    event FeeBpsUpdated(uint16 oldFeeBps, uint16 newFeeBps);
    event FeeCollectorUpdated(address oldCollector, address newCollector);
    event OwnershipTransferStarted(address indexed currentOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed oldOwner, address indexed newOwner);

    // ──────────────────────────────────────────────────── modifiers ─────────

    modifier ensure(uint256 deadline) {
        require(deadline >= block.timestamp, "StacoRouter: EXPIRED");
        _;
    }

    modifier nonReentrant() {
        require(_entered == 1, "StacoRouter: REENTRANCY");
        _entered = 2;
        _;
        _entered = 1;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "StacoRouter: NOT_OWNER");
        _;
    }

    // ─────────────────────────────────────────────────── constructor ────────

    constructor(
        address _stacoFactory,
        bytes32 _stacoPairInitCodeHash,
        address _weth,
        address _feeCollector,
        uint16 _feeBps
    ) {
        require(_stacoFactory != address(0) && _weth != address(0) && _feeCollector != address(0), "StacoRouter: ZERO_ADDRESS");
        require(_feeBps <= MAX_FEE_BPS, "StacoRouter: FEE_TOO_HIGH");
        WETH = _weth;
        owner = msg.sender;
        feeCollector = _feeCollector;
        feeBps = _feeBps;
        venues[VENUE_STACO] = Venue({factory: _stacoFactory, initCodeHash: _stacoPairInitCodeHash});
        emit VenueSet(VENUE_STACO, _stacoFactory, _stacoPairInitCodeHash);
        emit FeeCollectorUpdated(address(0), _feeCollector);
        emit FeeBpsUpdated(0, _feeBps);
    }

    receive() external payable {
        require(msg.sender == WETH, "StacoRouter: ETH_ONLY_FROM_WETH"); // only via WETH.withdraw
    }

    // ──────────────────────────────────────────────────── governance ────────

    /// @notice Register or update an external V2-style venue (e.g. Uniswap V2 on Robinhood Chain).
    /// @dev    Venue 0 (StacoDEX) is fixed at construction and cannot be overwritten.
    ///         If `probeTokenA/B` are provided, the registration is verified against a live pair:
    ///         the CREATE2-derived address must equal the factory's stored pair. This prevents
    ///         registering a venue whose pair derivation doesn't match — which would misroute funds.
    function setVenue(uint16 venueId, address factory, bytes32 initCodeHash, address probeTokenA, address probeTokenB)
        external
        onlyOwner
    {
        require(venueId != VENUE_STACO, "StacoRouter: CANNOT_OVERRIDE_STACO");
        if (factory != address(0) && probeTokenA != address(0) && probeTokenB != address(0)) {
            address live = IV2Factory(factory).getPair(probeTokenA, probeTokenB);
            require(live != address(0), "StacoRouter: PROBE_PAIR_MISSING");
            require(
                live == _pairForRaw(factory, initCodeHash, probeTokenA, probeTokenB),
                "StacoRouter: INIT_CODE_HASH_MISMATCH"
            );
        }
        venues[venueId] = Venue({factory: factory, initCodeHash: initCodeHash});
        emit VenueSet(venueId, factory, initCodeHash);
    }

    function setFeeBps(uint16 _feeBps) external onlyOwner {
        require(_feeBps <= MAX_FEE_BPS, "StacoRouter: FEE_TOO_HIGH");
        emit FeeBpsUpdated(feeBps, _feeBps);
        feeBps = _feeBps;
    }

    function setFeeCollector(address _feeCollector) external onlyOwner {
        require(_feeCollector != address(0), "StacoRouter: ZERO_ADDRESS");
        emit FeeCollectorUpdated(feeCollector, _feeCollector);
        feeCollector = _feeCollector;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        require(msg.sender == pendingOwner, "StacoRouter: NOT_PENDING_OWNER");
        emit OwnershipTransferred(owner, pendingOwner);
        owner = pendingOwner;
        pendingOwner = address(0);
    }

    /// @notice Rescue tokens accidentally sent to the router. The router never
    ///         holds user funds between transactions, so this cannot touch swaps,
    ///         liquidity, or pool reserves.
    function rescueToken(address token, address to, uint256 amount) external onlyOwner {
        TransferHelper.safeTransfer(token, to, amount);
    }

    function rescueETH(address to, uint256 amount) external onlyOwner {
        TransferHelper.safeTransferETH(to, amount);
    }

    // ─────────────────────────────────────────────────── fee helpers ────────

    /// @dev fee taken from an exact gross input.
    function _feeFromGross(uint256 gross) internal view returns (uint256) {
        return (gross * feeBps) / BPS_DENOMINATOR;
    }

    /// @dev gross input required so that gross - fee(gross) >= net (ceil division).
    function _grossFromNet(uint256 net) internal view returns (uint256) {
        uint256 keepBps = BPS_DENOMINATOR - feeBps;
        return (net * BPS_DENOMINATOR + keepBps - 1) / keepBps;
    }

    // ─────────────────────────────────────────────── venue & pair math ──────

    function _venue(uint16 venueId) internal view returns (Venue memory v) {
        v = venues[venueId];
        require(v.factory != address(0), "StacoRouter: UNKNOWN_VENUE");
    }

    function sortTokens(address tokenA, address tokenB) public pure returns (address token0, address token1) {
        require(tokenA != tokenB, "StacoRouter: IDENTICAL_ADDRESSES");
        (token0, token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        require(token0 != address(0), "StacoRouter: ZERO_ADDRESS");
    }

    function _pairForRaw(address factory, bytes32 initCodeHash, address tokenA, address tokenB)
        internal
        pure
        returns (address pair)
    {
        (address token0, address token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        pair = address(
            uint160(
                uint256(
                    keccak256(
                        abi.encodePacked(hex"ff", factory, keccak256(abi.encodePacked(token0, token1)), initCodeHash)
                    )
                )
            )
        );
    }

    /// @notice Deterministic (CREATE2) pair address on a venue.
    function pairFor(uint16 venueId, address tokenA, address tokenB) public view returns (address pair) {
        Venue memory v = _venue(venueId);
        (address token0, address token1) = sortTokens(tokenA, tokenB);
        pair = _pairForRaw(v.factory, v.initCodeHash, token0, token1);
    }

    function getReserves(uint16 venueId, address tokenA, address tokenB)
        public
        view
        returns (uint256 reserveA, uint256 reserveB)
    {
        (address token0,) = sortTokens(tokenA, tokenB);
        (uint256 reserve0, uint256 reserve1,) = IV2Pair(pairFor(venueId, tokenA, tokenB)).getReserves();
        (reserveA, reserveB) = tokenA == token0 ? (reserve0, reserve1) : (reserve1, reserve0);
    }

    /// @notice Given some asset amount and reserves, returns an equivalent amount of the other asset.
    function quote(uint256 amountA, uint256 reserveA, uint256 reserveB) public pure returns (uint256 amountB) {
        require(amountA > 0, "StacoRouter: INSUFFICIENT_AMOUNT");
        require(reserveA > 0 && reserveB > 0, "StacoRouter: INSUFFICIENT_LIQUIDITY");
        amountB = (amountA * reserveB) / reserveA;
    }

    /// @dev Canonical V2 output math (0.30% pool fee — 997/1000).
    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut)
        public
        pure
        returns (uint256 amountOut)
    {
        require(amountIn > 0, "StacoRouter: INSUFFICIENT_INPUT_AMOUNT");
        require(reserveIn > 0 && reserveOut > 0, "StacoRouter: INSUFFICIENT_LIQUIDITY");
        uint256 amountInWithFee = amountIn * 997;
        amountOut = (amountInWithFee * reserveOut) / (reserveIn * 1000 + amountInWithFee);
    }

    /// @dev Canonical V2 input math (0.30% pool fee — 997/1000).
    function getAmountIn(uint256 amountOut, uint256 reserveIn, uint256 reserveOut)
        public
        pure
        returns (uint256 amountIn)
    {
        require(amountOut > 0, "StacoRouter: INSUFFICIENT_OUTPUT_AMOUNT");
        require(reserveIn > 0 && reserveOut > 0, "StacoRouter: INSUFFICIENT_LIQUIDITY");
        uint256 numerator = reserveIn * amountOut * 1000;
        uint256 denominator = (reserveOut - amountOut) * 997;
        amountIn = numerator / denominator + 1;
    }

    /// @notice Chained output amounts along a path on a venue (pool math only — no router fee).
    function getAmountsOut(uint16 venueId, uint256 amountIn, address[] memory path)
        public
        view
        returns (uint256[] memory amounts)
    {
        require(path.length >= 2, "StacoRouter: INVALID_PATH");
        amounts = new uint256[](path.length);
        amounts[0] = amountIn;
        for (uint256 i; i < path.length - 1; i++) {
            (uint256 reserveIn, uint256 reserveOut) = getReserves(venueId, path[i], path[i + 1]);
            amounts[i + 1] = getAmountOut(amounts[i], reserveIn, reserveOut);
        }
    }

    /// @notice Chained input amounts along a path on a venue (pool math only — no router fee).
    function getAmountsIn(uint16 venueId, uint256 amountOut, address[] memory path)
        public
        view
        returns (uint256[] memory amounts)
    {
        require(path.length >= 2, "StacoRouter: INVALID_PATH");
        amounts = new uint256[](path.length);
        amounts[amounts.length - 1] = amountOut;
        for (uint256 i = path.length - 1; i > 0; i--) {
            (uint256 reserveIn, uint256 reserveOut) = getReserves(venueId, path[i - 1], path[i]);
            amounts[i - 1] = getAmountIn(amounts[i], reserveIn, reserveOut);
        }
    }

    /// @notice UI/agent helper: for a gross exact-in amount, returns the router fee
    ///         and the pool amounts computed on the net input.
    function quoteExactIn(uint16 venueId, uint256 amountIn, address[] calldata path)
        external
        view
        returns (uint256 feeAmount, uint256[] memory amounts)
    {
        feeAmount = _feeFromGross(amountIn);
        amounts = getAmountsOut(venueId, amountIn - feeAmount, path);
    }

    /// @notice UI/agent helper: for a desired exact output, returns the gross input
    ///         required (router fee included) and its fee component.
    function quoteExactOut(uint16 venueId, uint256 amountOut, address[] calldata path)
        external
        view
        returns (uint256 grossAmountIn, uint256 feeAmount, uint256[] memory amounts)
    {
        amounts = getAmountsIn(venueId, amountOut, path);
        grossAmountIn = _grossFromNet(amounts[0]);
        feeAmount = grossAmountIn - amounts[0];
    }

    // ─────────────────────────────────────────────── internal swap core ─────

    /// @dev Requires the initial net amount to have already been sent to the first pair.
    function _swap(Venue memory v, uint256[] memory amounts, address[] memory path, address _to) internal {
        for (uint256 i; i < path.length - 1; i++) {
            (address input, address output) = (path[i], path[i + 1]);
            (address token0,) = sortTokens(input, output);
            uint256 amountOut = amounts[i + 1];
            (uint256 amount0Out, uint256 amount1Out) =
                input == token0 ? (uint256(0), amountOut) : (amountOut, uint256(0));
            address to = i < path.length - 2 ? _pairForRaw(v.factory, v.initCodeHash, output, path[i + 2]) : _to;
            IV2Pair(_pairForRaw(v.factory, v.initCodeHash, input, output)).swap(amount0Out, amount1Out, to, new bytes(0));
        }
    }

    /// @dev Balance-delta variant for fee-on-transfer tokens. Input must already be at the first pair.
    function _swapSupportingFeeOnTransferTokens(Venue memory v, address[] memory path, address _to) internal {
        for (uint256 i; i < path.length - 1; i++) {
            (address input, address output) = (path[i], path[i + 1]);
            (address token0,) = sortTokens(input, output);
            IV2Pair pair = IV2Pair(_pairForRaw(v.factory, v.initCodeHash, input, output));
            uint256 amountInput;
            uint256 amountOutput;
            {
                (uint256 reserve0, uint256 reserve1,) = pair.getReserves();
                (uint256 reserveInput, uint256 reserveOutput) =
                    input == token0 ? (reserve0, reserve1) : (reserve1, reserve0);
                amountInput = IERC20Minimal(input).balanceOf(address(pair)) - reserveInput;
                amountOutput = getAmountOut(amountInput, reserveInput, reserveOutput);
            }
            (uint256 amount0Out, uint256 amount1Out) =
                input == token0 ? (uint256(0), amountOutput) : (amountOutput, uint256(0));
            address to = i < path.length - 2 ? _pairForRaw(v.factory, v.initCodeHash, output, path[i + 2]) : _to;
            pair.swap(amount0Out, amount1Out, to, new bytes(0));
        }
    }

    // ────────────────────────────────────────────────── swaps: exact in ─────

    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external nonReentrant ensure(deadline) returns (uint256[] memory amounts) {
        uint256 fee = _feeFromGross(amountIn);
        if (fee > 0) TransferHelper.safeTransferFrom(path[0], msg.sender, feeCollector, fee);
        amounts = getAmountsOut(venueId, amountIn - fee, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT_AMOUNT");
        {
            Venue memory v = _venue(venueId);
            TransferHelper.safeTransferFrom(
                path[0], msg.sender, _pairForRaw(v.factory, v.initCodeHash, path[0], path[1]), amounts[0]
            );
            _swap(v, amounts, path, to);
        }
        emit SwapWithFee(
            msg.sender, path[0], path[path.length - 1], to, venueId, amountIn, amounts[amounts.length - 1], fee
        );
    }

    function swapExactETHForTokens(
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external payable nonReentrant ensure(deadline) returns (uint256[] memory amounts) {
        require(path[0] == WETH, "StacoRouter: INVALID_PATH");
        uint256 fee = _feeFromGross(msg.value);
        amounts = getAmountsOut(venueId, msg.value - fee, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT_AMOUNT");
        if (fee > 0) TransferHelper.safeTransferETH(feeCollector, fee);
        {
            Venue memory v = _venue(venueId);
            IWETH(WETH).deposit{value: msg.value - fee}();
            assert(IWETH(WETH).transfer(_pairForRaw(v.factory, v.initCodeHash, path[0], path[1]), amounts[0]));
            _swap(v, amounts, path, to);
        }
        emit SwapWithFee(
            msg.sender, path[0], path[path.length - 1], to, venueId, msg.value, amounts[amounts.length - 1], fee
        );
    }

    function swapExactTokensForETH(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external nonReentrant ensure(deadline) returns (uint256[] memory amounts) {
        require(path[path.length - 1] == WETH, "StacoRouter: INVALID_PATH");
        uint256 fee = _feeFromGross(amountIn);
        if (fee > 0) TransferHelper.safeTransferFrom(path[0], msg.sender, feeCollector, fee);
        amounts = getAmountsOut(venueId, amountIn - fee, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT_AMOUNT");
        {
            Venue memory v = _venue(venueId);
            TransferHelper.safeTransferFrom(
                path[0], msg.sender, _pairForRaw(v.factory, v.initCodeHash, path[0], path[1]), amounts[0]
            );
            _swap(v, amounts, path, address(this));
        }
        uint256 amountOut = amounts[amounts.length - 1];
        IWETH(WETH).withdraw(amountOut);
        TransferHelper.safeTransferETH(to, amountOut);
        emit SwapWithFee(msg.sender, path[0], WETH, to, venueId, amountIn, amountOut, fee);
    }

    // ───────────────────────────────────────────────── swaps: exact out ─────

    function swapTokensForExactTokens(
        uint256 amountOut,
        uint256 amountInMax,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external nonReentrant ensure(deadline) returns (uint256[] memory amounts) {
        amounts = getAmountsIn(venueId, amountOut, path);
        uint256 gross = _grossFromNet(amounts[0]);
        require(gross <= amountInMax, "StacoRouter: EXCESSIVE_INPUT_AMOUNT");
        uint256 fee = gross - amounts[0];
        {
            Venue memory v = _venue(venueId);
            if (fee > 0) TransferHelper.safeTransferFrom(path[0], msg.sender, feeCollector, fee);
            TransferHelper.safeTransferFrom(
                path[0], msg.sender, _pairForRaw(v.factory, v.initCodeHash, path[0], path[1]), amounts[0]
            );
            _swap(v, amounts, path, to);
        }
        emit SwapWithFee(
            msg.sender, path[0], path[path.length - 1], to, venueId, gross, amounts[amounts.length - 1], fee
        );
    }

    function swapTokensForExactETH(
        uint256 amountOut,
        uint256 amountInMax,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external nonReentrant ensure(deadline) returns (uint256[] memory amounts) {
        require(path[path.length - 1] == WETH, "StacoRouter: INVALID_PATH");
        amounts = getAmountsIn(venueId, amountOut, path);
        uint256 gross = _grossFromNet(amounts[0]);
        require(gross <= amountInMax, "StacoRouter: EXCESSIVE_INPUT_AMOUNT");
        uint256 fee = gross - amounts[0];
        {
            Venue memory v = _venue(venueId);
            if (fee > 0) TransferHelper.safeTransferFrom(path[0], msg.sender, feeCollector, fee);
            TransferHelper.safeTransferFrom(
                path[0], msg.sender, _pairForRaw(v.factory, v.initCodeHash, path[0], path[1]), amounts[0]
            );
            _swap(v, amounts, path, address(this));
        }
        IWETH(WETH).withdraw(amountOut);
        TransferHelper.safeTransferETH(to, amountOut);
        emit SwapWithFee(msg.sender, path[0], WETH, to, venueId, gross, amountOut, fee);
    }

    function swapETHForExactTokens(uint256 amountOut, address[] calldata path, address to, uint256 deadline, uint16 venueId)
        external
        payable
        nonReentrant
        ensure(deadline)
        returns (uint256[] memory amounts)
    {
        require(path[0] == WETH, "StacoRouter: INVALID_PATH");
        amounts = getAmountsIn(venueId, amountOut, path);
        uint256 gross = _grossFromNet(amounts[0]);
        require(gross <= msg.value, "StacoRouter: EXCESSIVE_INPUT_AMOUNT");
        uint256 fee = gross - amounts[0];
        if (fee > 0) TransferHelper.safeTransferETH(feeCollector, fee);
        {
            Venue memory v = _venue(venueId);
            IWETH(WETH).deposit{value: amounts[0]}();
            assert(IWETH(WETH).transfer(_pairForRaw(v.factory, v.initCodeHash, path[0], path[1]), amounts[0]));
            _swap(v, amounts, path, to);
        }
        // refund unspent ETH
        if (msg.value > gross) TransferHelper.safeTransferETH(msg.sender, msg.value - gross);
        emit SwapWithFee(msg.sender, WETH, path[path.length - 1], to, venueId, gross, amountOut, fee);
    }

    // ─────────────────────────────── swaps: fee-on-transfer token support ───

    function swapExactTokensForTokensSupportingFeeOnTransferTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external nonReentrant ensure(deadline) {
        uint256 fee = _feeFromGross(amountIn);
        uint256 balanceBefore = IERC20Minimal(path[path.length - 1]).balanceOf(to);
        {
            Venue memory v = _venue(venueId);
            if (fee > 0) TransferHelper.safeTransferFrom(path[0], msg.sender, feeCollector, fee);
            TransferHelper.safeTransferFrom(
                path[0], msg.sender, _pairForRaw(v.factory, v.initCodeHash, path[0], path[1]), amountIn - fee
            );
            _swapSupportingFeeOnTransferTokens(v, path, to);
        }
        uint256 amountOut = IERC20Minimal(path[path.length - 1]).balanceOf(to) - balanceBefore;
        require(amountOut >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT_AMOUNT");
        emit SwapWithFee(msg.sender, path[0], path[path.length - 1], to, venueId, amountIn, amountOut, fee);
    }

    function swapExactETHForTokensSupportingFeeOnTransferTokens(
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external payable nonReentrant ensure(deadline) {
        require(path[0] == WETH, "StacoRouter: INVALID_PATH");
        uint256 fee = _feeFromGross(msg.value);
        uint256 balanceBefore = IERC20Minimal(path[path.length - 1]).balanceOf(to);
        if (fee > 0) TransferHelper.safeTransferETH(feeCollector, fee);
        {
            Venue memory v = _venue(venueId);
            IWETH(WETH).deposit{value: msg.value - fee}();
            assert(IWETH(WETH).transfer(_pairForRaw(v.factory, v.initCodeHash, path[0], path[1]), msg.value - fee));
            _swapSupportingFeeOnTransferTokens(v, path, to);
        }
        uint256 amountOut = IERC20Minimal(path[path.length - 1]).balanceOf(to) - balanceBefore;
        require(amountOut >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT_AMOUNT");
        emit SwapWithFee(msg.sender, WETH, path[path.length - 1], to, venueId, msg.value, amountOut, fee);
    }

    function swapExactTokensForETHSupportingFeeOnTransferTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external nonReentrant ensure(deadline) {
        require(path[path.length - 1] == WETH, "StacoRouter: INVALID_PATH");
        uint256 fee = _feeFromGross(amountIn);
        {
            Venue memory v = _venue(venueId);
            if (fee > 0) TransferHelper.safeTransferFrom(path[0], msg.sender, feeCollector, fee);
            TransferHelper.safeTransferFrom(
                path[0], msg.sender, _pairForRaw(v.factory, v.initCodeHash, path[0], path[1]), amountIn - fee
            );
            _swapSupportingFeeOnTransferTokens(v, path, address(this));
        }
        uint256 amountOut = IWETH(WETH).balanceOf(address(this));
        require(amountOut >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT_AMOUNT");
        IWETH(WETH).withdraw(amountOut);
        TransferHelper.safeTransferETH(to, amountOut);
        emit SwapWithFee(msg.sender, path[0], WETH, to, venueId, amountIn, amountOut, fee);
    }

    // ─────────────────────────────── liquidity (StacoDEX venue only, no fee) ─

    function _addLiquidity(
        address tokenA,
        address tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin
    ) internal returns (uint256 amountA, uint256 amountB) {
        address factory = venues[VENUE_STACO].factory;
        if (IV2Factory(factory).getPair(tokenA, tokenB) == address(0)) {
            IV2Factory(factory).createPair(tokenA, tokenB);
        }
        (uint256 reserveA, uint256 reserveB) = getReserves(VENUE_STACO, tokenA, tokenB);
        if (reserveA == 0 && reserveB == 0) {
            (amountA, amountB) = (amountADesired, amountBDesired);
        } else {
            uint256 amountBOptimal = quote(amountADesired, reserveA, reserveB);
            if (amountBOptimal <= amountBDesired) {
                require(amountBOptimal >= amountBMin, "StacoRouter: INSUFFICIENT_B_AMOUNT");
                (amountA, amountB) = (amountADesired, amountBOptimal);
            } else {
                uint256 amountAOptimal = quote(amountBDesired, reserveB, reserveA);
                assert(amountAOptimal <= amountADesired);
                require(amountAOptimal >= amountAMin, "StacoRouter: INSUFFICIENT_A_AMOUNT");
                (amountA, amountB) = (amountAOptimal, amountBDesired);
            }
        }
    }

    function addLiquidity(
        address tokenA,
        address tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    ) external nonReentrant ensure(deadline) returns (uint256 amountA, uint256 amountB, uint256 liquidity) {
        (amountA, amountB) = _addLiquidity(tokenA, tokenB, amountADesired, amountBDesired, amountAMin, amountBMin);
        address pair = pairFor(VENUE_STACO, tokenA, tokenB);
        TransferHelper.safeTransferFrom(tokenA, msg.sender, pair, amountA);
        TransferHelper.safeTransferFrom(tokenB, msg.sender, pair, amountB);
        liquidity = IV2Pair(pair).mint(to);
    }

    function addLiquidityETH(
        address token,
        uint256 amountTokenDesired,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    ) external payable nonReentrant ensure(deadline) returns (uint256 amountToken, uint256 amountETH, uint256 liquidity) {
        (amountToken, amountETH) =
            _addLiquidity(token, WETH, amountTokenDesired, msg.value, amountTokenMin, amountETHMin);
        address pair = pairFor(VENUE_STACO, token, WETH);
        TransferHelper.safeTransferFrom(token, msg.sender, pair, amountToken);
        IWETH(WETH).deposit{value: amountETH}();
        assert(IWETH(WETH).transfer(pair, amountETH));
        liquidity = IV2Pair(pair).mint(to);
        // refund dust ETH, if any
        if (msg.value > amountETH) TransferHelper.safeTransferETH(msg.sender, msg.value - amountETH);
    }

    function removeLiquidity(
        address tokenA,
        address tokenB,
        uint256 liquidity,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    ) public nonReentrant ensure(deadline) returns (uint256 amountA, uint256 amountB) {
        (amountA, amountB) = _removeLiquidity(tokenA, tokenB, liquidity, amountAMin, amountBMin, to);
    }

    function _removeLiquidity(
        address tokenA,
        address tokenB,
        uint256 liquidity,
        uint256 amountAMin,
        uint256 amountBMin,
        address to
    ) internal returns (uint256 amountA, uint256 amountB) {
        address pair = pairFor(VENUE_STACO, tokenA, tokenB);
        IV2Pair(pair).transferFrom(msg.sender, pair, liquidity); // send liquidity to pair
        (uint256 amount0, uint256 amount1) = IV2Pair(pair).burn(to);
        (address token0,) = sortTokens(tokenA, tokenB);
        (amountA, amountB) = tokenA == token0 ? (amount0, amount1) : (amount1, amount0);
        require(amountA >= amountAMin, "StacoRouter: INSUFFICIENT_A_AMOUNT");
        require(amountB >= amountBMin, "StacoRouter: INSUFFICIENT_B_AMOUNT");
    }

    function removeLiquidityETH(
        address token,
        uint256 liquidity,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    ) external nonReentrant ensure(deadline) returns (uint256 amountToken, uint256 amountETH) {
        (amountToken, amountETH) = _removeLiquidity(token, WETH, liquidity, amountTokenMin, amountETHMin, address(this));
        TransferHelper.safeTransfer(token, to, amountToken);
        IWETH(WETH).withdraw(amountETH);
        TransferHelper.safeTransferETH(to, amountETH);
    }

    function removeLiquidityETHSupportingFeeOnTransferTokens(
        address token,
        uint256 liquidity,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    ) external nonReentrant ensure(deadline) returns (uint256 amountETH) {
        (, amountETH) = _removeLiquidity(token, WETH, liquidity, amountTokenMin, amountETHMin, address(this));
        TransferHelper.safeTransfer(token, to, IERC20Minimal(token).balanceOf(address(this)));
        IWETH(WETH).withdraw(amountETH);
        TransferHelper.safeTransferETH(to, amountETH);
    }
}
