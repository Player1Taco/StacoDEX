// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title StacoDEX — Uniswap V2-style AMM with a transparent house fee and multi-venue routing
/// @notice Flat, self-contained deployment: Factory → Pair → Router. No external imports.
/// @dev Deployed on Robinhood Chain (chainId 4663). House fee is 25 bps on input, capped at 100 bps.

// ═══════════════════════════════════════════════════════════════════════════
//  LIBRARIES
// ═══════════════════════════════════════════════════════════════════════════

library Math {
    function min(uint256 x, uint256 y) internal pure returns (uint256) {
        return x < y ? x : y;
    }

    function sqrt(uint256 y) internal pure returns (uint256 z) {
        if (y > 3) {
            z = y;
            uint256 x = y / 2 + 1;
            while (x < z) {
                z = x;
                x = (y / x + x) / 2;
            }
        } else if (y != 0) {
            z = 1;
        }
    }
}

library SafeMath {
    function add(uint256 a, uint256 b) internal pure returns (uint256) {
        uint256 c = a + b;
        require(c >= a, "SafeMath: overflow");
        return c;
    }

    function sub(uint256 a, uint256 b) internal pure returns (uint256) {
        require(b <= a, "SafeMath: underflow");
        return a - b;
    }

    function mul(uint256 a, uint256 b) internal pure returns (uint256) {
        if (a == 0) return 0;
        uint256 c = a * b;
        require(c / a == b, "SafeMath: overflow");
        return c;
    }
}

library UQ112x112 {
    uint224 constant Q112 = 2 ** 112;

    function encode(uint112 y) internal pure returns (uint224 z) {
        z = uint224(y) * Q112;
    }

    function uqdiv(uint224 x, uint112 y) internal pure returns (uint224 z) {
        z = x / uint224(y);
    }
}

// ═══════════════════════════════════════════════════════════════════════════
//  INTERFACES
// ═══════════════════════════════════════════════════════════════════════════

interface IERC20 {
    function name() external view returns (string memory);
    function symbol() external view returns (string memory);
    function decimals() external view returns (uint8);
    function totalSupply() external view returns (uint256);
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
}

interface IWETH {
    function deposit() external payable;
    function withdraw(uint256) external;
    function transfer(address to, uint256 value) external returns (bool);
    function balanceOf(address) external view returns (uint256);
}

interface IStacoFactory {
    function getPair(address tokenA, address tokenB) external view returns (address pair);
    function createPair(address tokenA, address tokenB) external returns (address pair);
    function allPairs(uint256) external view returns (address pair);
    function allPairsLength() external view returns (uint256);
    function pairCodeHash() external view returns (bytes32);
    function feeTo() external view returns (address);

    event PairCreated(address indexed token0, address indexed token1, address pair, uint256);
}

interface IStacoPair {
    function factory() external view returns (address);
    function token0() external view returns (address);
    function token1() external view returns (address);
    function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast);
    function mint(address to) external returns (uint256 liquidity);
    function burn(address to) external returns (uint256 amount0, uint256 amount1);
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external;
    function sync() external;
    function initialize(address, address) external;
    function totalSupply() external view returns (uint256);
    function balanceOf(address) external view returns (uint256);
    function approve(address spender, uint256 value) external returns (bool);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

// ═══════════════════════════════════════════════════════════════════════════
//  STACO ERC-20 (LP token base)
// ═══════════════════════════════════════════════════════════════════════════

contract StacoERC20 {
    using SafeMath for uint256;

    string public constant name = "StacoDEX LP Token";
    string public constant symbol = "STACO-LP";
    uint8 public constant decimals = 18;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    bytes32 public DOMAIN_SEPARATOR;
    bytes32 public constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");
    mapping(address => uint256) public nonces;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor() {
        DOMAIN_SEPARATOR = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes(name)),
                keccak256(bytes("1")),
                block.chainid,
                address(this)
            )
        );
    }

    function _mint(address to, uint256 value) internal {
        totalSupply = totalSupply.add(value);
        balanceOf[to] = balanceOf[to].add(value);
        emit Transfer(address(0), to, value);
    }

    function _burn(address from, uint256 value) internal {
        balanceOf[from] = balanceOf[from].sub(value);
        totalSupply = totalSupply.sub(value);
        emit Transfer(from, address(0), value);
    }

    function _approve(address owner, address spender, uint256 value) private {
        allowance[owner][spender] = value;
        emit Approval(owner, spender, value);
    }

    function _transfer(address from, address to, uint256 value) private {
        balanceOf[from] = balanceOf[from].sub(value);
        balanceOf[to] = balanceOf[to].add(value);
        emit Transfer(from, to, value);
    }

    function approve(address spender, uint256 value) external returns (bool) {
        _approve(msg.sender, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _transfer(msg.sender, to, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        if (allowance[from][msg.sender] != type(uint256).max) {
            allowance[from][msg.sender] = allowance[from][msg.sender].sub(value);
        }
        _transfer(from, to, value);
        return true;
    }

    function permit(
        address owner,
        address spender,
        uint256 value,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        require(deadline >= block.timestamp, "StacoERC20: EXPIRED");
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                DOMAIN_SEPARATOR,
                keccak256(abi.encode(PERMIT_TYPEHASH, owner, spender, value, nonces[owner]++, deadline))
            )
        );
        address recoveredAddress = ecrecover(digest, v, r, s);
        require(recoveredAddress != address(0) && recoveredAddress == owner, "StacoERC20: INVALID_SIGNATURE");
        _approve(owner, spender, value);
    }
}

// ═══════════════════════════════════════════════════════════════════════════
//  STACO PAIR (constant-product AMM pool, 0.30% LP fee)
// ═══════════════════════════════════════════════════════════════════════════

contract StacoPair is StacoERC20 {
    using SafeMath for uint256;
    using UQ112x112 for uint224;

    uint256 public constant MINIMUM_LIQUIDITY = 10 ** 3;

    address public factory;
    address public token0;
    address public token1;

    uint112 private reserve0;
    uint112 private reserve1;
    uint32 private blockTimestampLast;

    uint256 public price0CumulativeLast;
    uint256 public price1CumulativeLast;
    uint256 public kLast;

    uint256 private unlocked = 1;
    modifier lock() {
        require(unlocked == 1, "StacoPair: LOCKED");
        unlocked = 0;
        _;
        unlocked = 1;
    }

    event Mint(address indexed sender, uint256 amount0, uint256 amount1);
    event Burn(address indexed sender, uint256 amount0, uint256 amount1, address indexed to);
    event Swap(
        address indexed sender,
        uint256 amount0In,
        uint256 amount1In,
        uint256 amount0Out,
        uint256 amount1Out,
        address indexed to
    );
    event Sync(uint112 reserve0, uint112 reserve1);

    constructor() StacoERC20() {
        factory = msg.sender;
    }

    function initialize(address _token0, address _token1) external {
        require(msg.sender == factory, "StacoPair: FORBIDDEN");
        token0 = _token0;
        token1 = _token1;
    }

    function getReserves() public view returns (uint112 _reserve0, uint112 _reserve1, uint32 _blockTimestampLast) {
        _reserve0 = reserve0;
        _reserve1 = reserve1;
        _blockTimestampLast = blockTimestampLast;
    }

    function _safeTransfer(address token, address to, uint256 value) private {
        (bool success, bytes memory data) = token.call(abi.encodeWithSelector(IERC20.transfer.selector, to, value));
        require(success && (data.length == 0 || abi.decode(data, (bool))), "StacoPair: TRANSFER_FAILED");
    }

    function _update(uint256 balance0, uint256 balance1, uint112 _reserve0, uint112 _reserve1) private {
        require(balance0 <= type(uint112).max && balance1 <= type(uint112).max, "StacoPair: OVERFLOW");
        uint32 blockTimestamp = uint32(block.timestamp % 2 ** 32);
        unchecked {
            uint32 timeElapsed = blockTimestamp - blockTimestampLast;
            if (timeElapsed > 0 && _reserve0 != 0 && _reserve1 != 0) {
                price0CumulativeLast += uint256(UQ112x112.encode(_reserve1).uqdiv(_reserve0)) * timeElapsed;
                price1CumulativeLast += uint256(UQ112x112.encode(_reserve0).uqdiv(_reserve1)) * timeElapsed;
            }
        }
        reserve0 = uint112(balance0);
        reserve1 = uint112(balance1);
        blockTimestampLast = blockTimestamp;
        emit Sync(reserve0, reserve1);
    }

    function _mintFee(uint112 _reserve0, uint112 _reserve1) private returns (bool feeOn) {
        address feeTo = IStacoFactory(factory).feeTo();
        feeOn = feeTo != address(0);
        uint256 _kLast = kLast;
        if (feeOn) {
            if (_kLast != 0) {
                uint256 rootK = Math.sqrt(uint256(_reserve0) * uint256(_reserve1));
                uint256 rootKLast = Math.sqrt(_kLast);
                if (rootK > rootKLast) {
                    uint256 numerator = totalSupply * (rootK - rootKLast);
                    uint256 denominator = rootK * 5 + rootKLast;
                    uint256 liquidity = numerator / denominator;
                    if (liquidity > 0) _mint(feeTo, liquidity);
                }
            }
        } else if (_kLast != 0) {
            kLast = 0;
        }
    }

    function mint(address to) external lock returns (uint256 liquidity) {
        (uint112 _reserve0, uint112 _reserve1, ) = getReserves();
        uint256 balance0 = IERC20(token0).balanceOf(address(this));
        uint256 balance1 = IERC20(token1).balanceOf(address(this));
        uint256 amount0 = balance0.sub(uint256(_reserve0));
        uint256 amount1 = balance1.sub(uint256(_reserve1));

        bool feeOn = _mintFee(_reserve0, _reserve1);
        uint256 _totalSupply = totalSupply;
        if (_totalSupply == 0) {
            liquidity = Math.sqrt(amount0 * amount1).sub(MINIMUM_LIQUIDITY);
            _mint(address(0), MINIMUM_LIQUIDITY);
        } else {
            liquidity = Math.min(
                (amount0 * _totalSupply) / uint256(_reserve0),
                (amount1 * _totalSupply) / uint256(_reserve1)
            );
        }
        require(liquidity > 0, "StacoPair: INSUFFICIENT_LIQUIDITY_MINTED");
        _mint(to, liquidity);
        _update(balance0, balance1, _reserve0, _reserve1);
        if (feeOn) kLast = uint256(reserve0) * uint256(reserve1);
        emit Mint(msg.sender, amount0, amount1);
    }

    function burn(address to) external lock returns (uint256 amount0, uint256 amount1) {
        (uint112 _reserve0, uint112 _reserve1, ) = getReserves();
        address _token0 = token0;
        address _token1 = token1;
        uint256 balance0 = IERC20(_token0).balanceOf(address(this));
        uint256 balance1 = IERC20(_token1).balanceOf(address(this));
        uint256 liquidity = balanceOf[address(this)];

        bool feeOn = _mintFee(_reserve0, _reserve1);
        uint256 _totalSupply = totalSupply;
        amount0 = (liquidity * balance0) / _totalSupply;
        amount1 = (liquidity * balance1) / _totalSupply;
        require(amount0 > 0 && amount1 > 0, "StacoPair: INSUFFICIENT_LIQUIDITY_BURNED");
        _burn(address(this), liquidity);
        _safeTransfer(_token0, to, amount0);
        _safeTransfer(_token1, to, amount1);
        balance0 = IERC20(_token0).balanceOf(address(this));
        balance1 = IERC20(_token1).balanceOf(address(this));
        _update(balance0, balance1, _reserve0, _reserve1);
        if (feeOn) kLast = uint256(reserve0) * uint256(reserve1);
        emit Burn(msg.sender, amount0, amount1, to);
    }

    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata) external lock {
        require(amount0Out > 0 || amount1Out > 0, "StacoPair: INSUFFICIENT_OUTPUT_AMOUNT");
        (uint112 _reserve0, uint112 _reserve1, ) = getReserves();
        require(amount0Out < uint256(_reserve0) && amount1Out < uint256(_reserve1), "StacoPair: INSUFFICIENT_LIQUIDITY");

        uint256 balance0;
        uint256 balance1;
        {
            address _token0 = token0;
            address _token1 = token1;
            require(to != _token0 && to != _token1, "StacoPair: INVALID_TO");
            if (amount0Out > 0) _safeTransfer(_token0, to, amount0Out);
            if (amount1Out > 0) _safeTransfer(_token1, to, amount1Out);
            balance0 = IERC20(_token0).balanceOf(address(this));
            balance1 = IERC20(_token1).balanceOf(address(this));
        }
        uint256 amount0In = balance0 > uint256(_reserve0) - amount0Out ? balance0 - (uint256(_reserve0) - amount0Out) : 0;
        uint256 amount1In = balance1 > uint256(_reserve1) - amount1Out ? balance1 - (uint256(_reserve1) - amount1Out) : 0;
        require(amount0In > 0 || amount1In > 0, "StacoPair: INSUFFICIENT_INPUT_AMOUNT");
        {
            uint256 balance0Adjusted = balance0 * 1000 - amount0In * 3;
            uint256 balance1Adjusted = balance1 * 1000 - amount1In * 3;
            require(
                balance0Adjusted * balance1Adjusted >= uint256(_reserve0) * uint256(_reserve1) * 1000000,
                "StacoPair: K"
            );
        }
        _update(balance0, balance1, _reserve0, _reserve1);
        emit Swap(msg.sender, amount0In, amount1In, amount0Out, amount1Out, to);
    }

    function sync() external lock {
        _update(
            IERC20(token0).balanceOf(address(this)),
            IERC20(token1).balanceOf(address(this)),
            reserve0,
            reserve1
        );
    }
}

// ═══════════════════════════════════════════════════════════════════════════
//  STACO FACTORY
// ═══════════════════════════════════════════════════════════════════════════

contract StacoFactory {
    address public feeTo;
    address public feeToSetter;

    mapping(address => mapping(address => address)) public getPair;
    address[] public allPairs;

    event PairCreated(address indexed token0, address indexed token1, address pair, uint256);

    constructor(address _feeToSetter) {
        require(_feeToSetter != address(0), "StacoFactory: ZERO_ADDRESS");
        feeToSetter = _feeToSetter;
    }

    function allPairsLength() external view returns (uint256) {
        return allPairs.length;
    }

    function pairCodeHash() external pure returns (bytes32) {
        return keccak256(type(StacoPair).creationCode);
    }

    function createPair(address tokenA, address tokenB) external returns (address pair) {
        require(tokenA != tokenB, "StacoFactory: IDENTICAL_ADDRESSES");
        (address token0, address token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        require(token0 != address(0), "StacoFactory: ZERO_ADDRESS");
        require(getPair[token0][token1] == address(0), "StacoFactory: PAIR_EXISTS");

        bytes memory bytecode = type(StacoPair).creationCode;
        bytes32 salt = keccak256(abi.encodePacked(token0, token1));
        assembly {
            pair := create2(0, add(bytecode, 32), mload(bytecode), salt)
        }
        require(pair != address(0), "StacoFactory: CREATE2_FAILED");

        IStacoPair(pair).initialize(token0, token1);
        getPair[token0][token1] = pair;
        getPair[token1][token0] = pair;
        allPairs.push(pair);
        emit PairCreated(token0, token1, pair, allPairs.length);
    }

    function setFeeTo(address _feeTo) external {
        require(msg.sender == feeToSetter, "StacoFactory: FORBIDDEN");
        feeTo = _feeTo;
    }

    function setFeeToSetter(address _feeToSetter) external {
        require(msg.sender == feeToSetter, "StacoFactory: FORBIDDEN");
        require(_feeToSetter != address(0), "StacoFactory: ZERO_ADDRESS");
        feeToSetter = _feeToSetter;
    }
}

// ═══════════════════════════════════════════════════════════════════════════
//  STACO ROUTER — multi-venue V2 router with transparent house fee
// ═══════════════════════════════════════════════════════════════════════════

/// @notice The house fee (feeBps) is deducted from amountIn BEFORE the swap.
///         It is capped at MAX_FEE_BPS (100 = 1%) immutably.
///         Liquidity operations (add/remove) carry NO house fee.
///         Venue 0 = StacoDEX's own factory. Venue 1+ = owner-registered external V2 forks.

contract StacoRouter {
    using SafeMath for uint256;

    // ── immutables ──
    address public immutable WETH;
    uint16 public constant MAX_FEE_BPS = 100; // hard cap: 1%
    uint16 public constant VENUE_STACO = 0;

    // ── owner state ──
    address public owner;
    uint16 public feeBps = 25; // default: 0.25%
    address public feeCollector;

    // ── venue registry ──
    struct Venue {
        address factory;
        bytes32 initCodeHash;
    }
    mapping(uint16 => Venue) public venues;

    // ── reentrancy guard ──
    uint256 private _status = 1;
    modifier nonReentrant() {
        require(_status == 1, "StacoRouter: REENTRANCY");
        _status = 2;
        _;
        _status = 1;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "StacoRouter: FORBIDDEN");
        _;
    }

    modifier ensure(uint256 deadline) {
        require(deadline >= block.timestamp, "StacoRouter: EXPIRED");
        _;
    }

    // ── events ──
    event SwapWithFee(
        address indexed sender,
        address indexed tokenIn,
        address indexed tokenOut,
        address recipient,
        uint16 venueId,
        uint256 amountIn,
        uint256 amountOut,
        uint256 feeAmount
    );
    event VenueSet(uint16 indexed venueId, address factory, bytes32 initCodeHash);

    constructor(
        address _weth,
        address _factory,
        bytes32 _initCodeHash,
        address _feeCollector
    ) {
        require(_weth != address(0), "StacoRouter: ZERO_WETH");
        require(_factory != address(0), "StacoRouter: ZERO_FACTORY");
        require(_feeCollector != address(0), "StacoRouter: ZERO_COLLECTOR");

        WETH = _weth;
        owner = msg.sender;
        feeCollector = _feeCollector;

        venues[VENUE_STACO] = Venue(_factory, _initCodeHash);
        emit VenueSet(VENUE_STACO, _factory, _initCodeHash);
    }

    receive() external payable {
        assert(msg.sender == WETH);
    }

    // ── admin ──
    function setOwner(address _owner) external onlyOwner {
        require(_owner != address(0), "StacoRouter: ZERO_ADDRESS");
        owner = _owner;
    }

    function setFee(uint16 _feeBps) external onlyOwner {
        require(_feeBps <= MAX_FEE_BPS, "StacoRouter: FEE_TOO_HIGH");
        feeBps = _feeBps;
    }

    function setFeeCollector(address _collector) external onlyOwner {
        require(_collector != address(0), "StacoRouter: ZERO_ADDRESS");
        feeCollector = _collector;
    }

    function setVenue(uint16 venueId, address factory, bytes32 initCodeHash) external onlyOwner {
        require(factory != address(0), "StacoRouter: ZERO_FACTORY");
        venues[venueId] = Venue(factory, initCodeHash);
        emit VenueSet(venueId, factory, initCodeHash);
    }

    // ── pair helpers ──
    function _sortTokens(address tokenA, address tokenB) internal pure returns (address t0, address t1) {
        require(tokenA != tokenB, "StacoRouter: IDENTICAL");
        (t0, t1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        require(t0 != address(0), "StacoRouter: ZERO_ADDRESS");
    }

    function pairFor(uint16 venueId, address tokenA, address tokenB) public view returns (address) {
        Venue storage v = venues[venueId];
        (address t0, address t1) = _sortTokens(tokenA, tokenB);
        return address(uint160(uint256(keccak256(abi.encodePacked(
            hex"ff",
            v.factory,
            keccak256(abi.encodePacked(t0, t1)),
            v.initCodeHash
        )))));
    }

    function getReserves(uint16 venueId, address tokenA, address tokenB)
        public view returns (uint256 reserveA, uint256 reserveB)
    {
        (address t0, ) = _sortTokens(tokenA, tokenB);
        (uint112 r0, uint112 r1, ) = IStacoPair(pairFor(venueId, tokenA, tokenB)).getReserves();
        (reserveA, reserveB) = tokenA == t0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
    }

    // ── pure AMM math ──
    function quote(uint256 amountA, uint256 reserveA, uint256 reserveB) public pure returns (uint256 amountB) {
        require(amountA > 0, "StacoRouter: INSUFFICIENT_AMOUNT");
        require(reserveA > 0 && reserveB > 0, "StacoRouter: INSUFFICIENT_LIQUIDITY");
        amountB = amountA.mul(reserveB) / reserveA;
    }

    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut)
        internal pure returns (uint256 amountOut)
    {
        require(amountIn > 0, "StacoRouter: INSUFFICIENT_INPUT");
        require(reserveIn > 0 && reserveOut > 0, "StacoRouter: INSUFFICIENT_LIQUIDITY");
        uint256 amountInWithFee = amountIn.mul(997);
        uint256 numerator = amountInWithFee.mul(reserveOut);
        uint256 denominator = reserveIn.mul(1000).add(amountInWithFee);
        amountOut = numerator / denominator;
    }

    function getAmountIn(uint256 amountOut, uint256 reserveIn, uint256 reserveOut)
        internal pure returns (uint256 amountIn)
    {
        require(amountOut > 0, "StacoRouter: INSUFFICIENT_OUTPUT");
        require(reserveIn > 0 && reserveOut > 0, "StacoRouter: INSUFFICIENT_LIQUIDITY");
        uint256 numerator = reserveIn.mul(amountOut).mul(1000);
        uint256 denominator = reserveOut.sub(amountOut).mul(997);
        amountIn = (numerator / denominator).add(1);
    }

    function getAmountsOut(uint16 venueId, uint256 amountIn, address[] memory path)
        public view returns (uint256[] memory amounts)
    {
        require(path.length >= 2, "StacoRouter: INVALID_PATH");
        amounts = new uint256[](path.length);
        amounts[0] = amountIn;
        for (uint256 i; i < path.length - 1; i++) {
            (uint256 rIn, uint256 rOut) = getReserves(venueId, path[i], path[i + 1]);
            amounts[i + 1] = getAmountOut(amounts[i], rIn, rOut);
        }
    }

    function getAmountsIn(uint16 venueId, uint256 amountOut, address[] memory path)
        public view returns (uint256[] memory amounts)
    {
        require(path.length >= 2, "StacoRouter: INVALID_PATH");
        amounts = new uint256[](path.length);
        amounts[amounts.length - 1] = amountOut;
        for (uint256 i = path.length - 1; i > 0; i--) {
            (uint256 rIn, uint256 rOut) = getReserves(venueId, path[i - 1], path[i]);
            amounts[i - 1] = getAmountIn(amounts[i], rIn, rOut);
        }
    }

    // ── quoting with house fee ──
    /// @notice Returns [feeAmount, amounts[]] where amounts[0] is the net input after fee
    function quoteExactIn(uint16 venueId, uint256 amountIn, address[] calldata path)
        external view returns (uint256 feeAmount, uint256[] memory amounts)
    {
        feeAmount = (amountIn * uint256(feeBps)) / 10000;
        uint256 netIn = amountIn - feeAmount;
        amounts = getAmountsOut(venueId, netIn, path);
    }

    function quoteExactOut(uint16 venueId, uint256 amountOut, address[] calldata path)
        external view returns (uint256 grossAmountIn, uint256 feeAmount, uint256[] memory amounts)
    {
        amounts = getAmountsIn(venueId, amountOut, path);
        uint256 netIn = amounts[0];
        grossAmountIn = (netIn * 10000 + uint256(feeBps) - 1) / (10000 - uint256(feeBps));
        feeAmount = grossAmountIn - netIn;
    }

    // ── internal swap execution ──
    function _collectFee(address token, uint256 feeAmount) private {
        if (feeAmount == 0) return;
        _safeTransferFrom(token, msg.sender, feeCollector, feeAmount);
    }

    function _safeTransferFrom(address token, address from, address to, uint256 value) private {
        (bool success, bytes memory data) = token.call(
            abi.encodeWithSelector(IERC20.transferFrom.selector, from, to, value)
        );
        require(success && (data.length == 0 || abi.decode(data, (bool))), "StacoRouter: TF_FAILED");
    }

    function _safeTransfer(address token, address to, uint256 value) private {
        (bool success, bytes memory data) = token.call(
            abi.encodeWithSelector(IERC20.transfer.selector, to, value)
        );
        require(success && (data.length == 0 || abi.decode(data, (bool))), "StacoRouter: T_FAILED");
    }

    function _swap(uint16 venueId, uint256[] memory amounts, address[] memory path, address _to) internal {
        for (uint256 i; i < path.length - 1; i++) {
            (address input, address output) = (path[i], path[i + 1]);
            (address t0, ) = _sortTokens(input, output);
            uint256 amountOut = amounts[i + 1];
            (uint256 a0Out, uint256 a1Out) = input == t0 ? (uint256(0), amountOut) : (amountOut, uint256(0));
            address to = i < path.length - 2 ? pairFor(venueId, output, path[i + 2]) : _to;
            IStacoPair(pairFor(venueId, input, output)).swap(a0Out, a1Out, to, new bytes(0));
        }
    }

    // ── exact-in swaps ──
    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external nonReentrant ensure(deadline) returns (uint256[] memory amounts) {
        uint256 fee = (amountIn * uint256(feeBps)) / 10000;
        uint256 netIn = amountIn - fee;
        amounts = getAmountsOut(venueId, netIn, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT");
        _collectFee(path[0], fee);
        _safeTransferFrom(path[0], msg.sender, pairFor(venueId, path[0], path[1]), amounts[0]);
        _swap(venueId, amounts, path, to);
        emit SwapWithFee(msg.sender, path[0], path[path.length - 1], to, venueId, amountIn, amounts[amounts.length - 1], fee);
    }

    function swapExactETHForTokens(
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external payable nonReentrant ensure(deadline) returns (uint256[] memory amounts) {
        require(path[0] == WETH, "StacoRouter: INVALID_PATH");
        uint256 amountIn = msg.value;
        uint256 fee = (amountIn * uint256(feeBps)) / 10000;
        uint256 netIn = amountIn - fee;
        amounts = getAmountsOut(venueId, netIn, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT");
        IWETH(WETH).deposit{value: amountIn}();
        if (fee > 0) assert(IWETH(WETH).transfer(feeCollector, fee));
        assert(IWETH(WETH).transfer(pairFor(venueId, path[0], path[1]), amounts[0]));
        _swap(venueId, amounts, path, to);
        emit SwapWithFee(msg.sender, path[0], path[path.length - 1], to, venueId, amountIn, amounts[amounts.length - 1], fee);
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
        uint256 fee = (amountIn * uint256(feeBps)) / 10000;
        uint256 netIn = amountIn - fee;
        amounts = getAmountsOut(venueId, netIn, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT");
        _collectFee(path[0], fee);
        _safeTransferFrom(path[0], msg.sender, pairFor(venueId, path[0], path[1]), amounts[0]);
        _swap(venueId, amounts, path, address(this));
        IWETH(WETH).withdraw(amounts[amounts.length - 1]);
        (bool sent, ) = to.call{value: amounts[amounts.length - 1]}("");
        require(sent, "StacoRouter: ETH_TRANSFER_FAILED");
        emit SwapWithFee(msg.sender, path[0], path[path.length - 1], to, venueId, amountIn, amounts[amounts.length - 1], fee);
    }

    // ── exact-out swaps ──
    function swapTokensForExactTokens(
        uint256 amountOut,
        uint256 amountInMax,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external nonReentrant ensure(deadline) returns (uint256[] memory amounts) {
        amounts = getAmountsIn(venueId, amountOut, path);
        uint256 netIn = amounts[0];
        uint256 grossIn = (netIn * 10000 + uint256(feeBps) - 1) / (10000 - uint256(feeBps));
        uint256 fee = grossIn - netIn;
        require(grossIn <= amountInMax, "StacoRouter: EXCESSIVE_INPUT");
        _collectFee(path[0], fee);
        _safeTransferFrom(path[0], msg.sender, pairFor(venueId, path[0], path[1]), amounts[0]);
        _swap(venueId, amounts, path, to);
        emit SwapWithFee(msg.sender, path[0], path[path.length - 1], to, venueId, grossIn, amountOut, fee);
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
        uint256 netIn = amounts[0];
        uint256 grossIn = (netIn * 10000 + uint256(feeBps) - 1) / (10000 - uint256(feeBps));
        uint256 fee = grossIn - netIn;
        require(grossIn <= amountInMax, "StacoRouter: EXCESSIVE_INPUT");
        _collectFee(path[0], fee);
        _safeTransferFrom(path[0], msg.sender, pairFor(venueId, path[0], path[1]), amounts[0]);
        _swap(venueId, amounts, path, address(this));
        IWETH(WETH).withdraw(amounts[amounts.length - 1]);
        (bool sent, ) = to.call{value: amounts[amounts.length - 1]}("");
        require(sent, "StacoRouter: ETH_TRANSFER_FAILED");
        emit SwapWithFee(msg.sender, path[0], path[path.length - 1], to, venueId, grossIn, amountOut, fee);
    }

    function swapETHForExactTokens(
        uint256 amountOut,
        address[] calldata path,
        address to,
        uint256 deadline,
        uint16 venueId
    ) external payable nonReentrant ensure(deadline) returns (uint256[] memory amounts) {
        require(path[0] == WETH, "StacoRouter: INVALID_PATH");
        amounts = getAmountsIn(venueId, amountOut, path);
        uint256 netIn = amounts[0];
        uint256 grossIn = (netIn * 10000 + uint256(feeBps) - 1) / (10000 - uint256(feeBps));
        uint256 fee = grossIn - netIn;
        require(grossIn <= msg.value, "StacoRouter: EXCESSIVE_INPUT");
        IWETH(WETH).deposit{value: grossIn}();
        if (fee > 0) assert(IWETH(WETH).transfer(feeCollector, fee));
        assert(IWETH(WETH).transfer(pairFor(venueId, path[0], path[1]), amounts[0]));
        _swap(venueId, amounts, path, to);
        if (msg.value > grossIn) {
            (bool sent, ) = msg.sender.call{value: msg.value - grossIn}("");
            require(sent, "StacoRouter: ETH_REFUND_FAILED");
        }
        emit SwapWithFee(msg.sender, path[0], path[path.length - 1], to, venueId, grossIn, amountOut, fee);
    }

    // ── fee-on-transfer variants ──
    function swapExactTokensForTokensSupportingFeeOnTransferTokens(
        uint256 amountIn, uint256 amountOutMin, address[] calldata path,
        address to, uint256 deadline, uint16 venueId
    ) external nonReentrant ensure(deadline) {
        uint256 fee = (amountIn * uint256(feeBps)) / 10000;
        _collectFee(path[0], fee);
        uint256 netIn = amountIn - fee;
        uint256 balBefore = IERC20(path[0]).balanceOf(pairFor(venueId, path[0], path[1]));
        _safeTransferFrom(path[0], msg.sender, pairFor(venueId, path[0], path[1]), netIn);
        _swapSupportingFeeOnTransferTokens(venueId, path, to);
        uint256 amountOut = IERC20(path[path.length - 1]).balanceOf(to);
        require(amountOut >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT");
        emit SwapWithFee(msg.sender, path[0], path[path.length - 1], to, venueId, amountIn, amountOut, fee);
    }

    function swapExactETHForTokensSupportingFeeOnTransferTokens(
        uint256 amountOutMin, address[] calldata path,
        address to, uint256 deadline, uint16 venueId
    ) external payable nonReentrant ensure(deadline) {
        require(path[0] == WETH, "StacoRouter: INVALID_PATH");
        uint256 amountIn = msg.value;
        uint256 fee = (amountIn * uint256(feeBps)) / 10000;
        uint256 netIn = amountIn - fee;
        IWETH(WETH).deposit{value: amountIn}();
        if (fee > 0) assert(IWETH(WETH).transfer(feeCollector, fee));
        assert(IWETH(WETH).transfer(pairFor(venueId, path[0], path[1]), netIn));
        uint256 balBefore = IERC20(path[path.length - 1]).balanceOf(to);
        _swapSupportingFeeOnTransferTokens(venueId, path, to);
        uint256 amountOut = IERC20(path[path.length - 1]).balanceOf(to) - balBefore;
        require(amountOut >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT");
        emit SwapWithFee(msg.sender, path[0], path[path.length - 1], to, venueId, amountIn, amountOut, fee);
    }

    function swapExactTokensForETHSupportingFeeOnTransferTokens(
        uint256 amountIn, uint256 amountOutMin, address[] calldata path,
        address to, uint256 deadline, uint16 venueId
    ) external nonReentrant ensure(deadline) {
        require(path[path.length - 1] == WETH, "StacoRouter: INVALID_PATH");
        uint256 fee = (amountIn * uint256(feeBps)) / 10000;
        _collectFee(path[0], fee);
        _safeTransferFrom(path[0], msg.sender, pairFor(venueId, path[0], path[1]), amountIn - fee);
        _swapSupportingFeeOnTransferTokens(venueId, path, address(this));
        uint256 amountOut = IWETH(WETH).balanceOf(address(this));
        require(amountOut >= amountOutMin, "StacoRouter: INSUFFICIENT_OUTPUT");
        IWETH(WETH).withdraw(amountOut);
        (bool sent, ) = to.call{value: amountOut}("");
        require(sent, "StacoRouter: ETH_TRANSFER_FAILED");
        emit SwapWithFee(msg.sender, path[0], path[path.length - 1], to, venueId, amountIn, amountOut, fee);
    }

    function _swapSupportingFeeOnTransferTokens(uint16 venueId, address[] memory path, address _to) internal {
        for (uint256 i; i < path.length - 1; i++) {
            (address input, address output) = (path[i], path[i + 1]);
            (address t0, ) = _sortTokens(input, output);
            IStacoPair pair = IStacoPair(pairFor(venueId, input, output));
            uint256 amountInput;
            uint256 amountOutput;
            {
                (uint112 r0, uint112 r1, ) = pair.getReserves();
                (uint256 rIn, uint256 rOut) = input == t0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
                amountInput = IERC20(input).balanceOf(address(pair)) - rIn;
                amountOutput = getAmountOut(amountInput, rIn, rOut);
            }
            (uint256 a0Out, uint256 a1Out) = input == t0 ? (uint256(0), amountOutput) : (amountOutput, uint256(0));
            address to = i < path.length - 2 ? pairFor(venueId, output, path[i + 2]) : _to;
            pair.swap(a0Out, a1Out, to, new bytes(0));
        }
    }

    // ── liquidity (venue 0 only, NO house fee) ──
    function _addLiquidity(
        address tokenA, address tokenB,
        uint256 amountADesired, uint256 amountBDesired,
        uint256 amountAMin, uint256 amountBMin
    ) internal returns (uint256 amountA, uint256 amountB) {
        Venue storage v = venues[VENUE_STACO];
        if (IStacoFactory(v.factory).getPair(tokenA, tokenB) == address(0)) {
            IStacoFactory(v.factory).createPair(tokenA, tokenB);
        }
        (uint256 rA, uint256 rB) = getReserves(VENUE_STACO, tokenA, tokenB);
        if (rA == 0 && rB == 0) {
            (amountA, amountB) = (amountADesired, amountBDesired);
        } else {
            uint256 amountBOptimal = quote(amountADesired, rA, rB);
            if (amountBOptimal <= amountBDesired) {
                require(amountBOptimal >= amountBMin, "StacoRouter: INSUFFICIENT_B_AMOUNT");
                (amountA, amountB) = (amountADesired, amountBOptimal);
            } else {
                uint256 amountAOptimal = quote(amountBDesired, rB, rA);
                assert(amountAOptimal <= amountADesired);
                require(amountAOptimal >= amountAMin, "StacoRouter: INSUFFICIENT_A_AMOUNT");
                (amountA, amountB) = (amountAOptimal, amountBDesired);
            }
        }
    }

    function addLiquidity(
        address tokenA, address tokenB,
        uint256 amountADesired, uint256 amountBDesired,
        uint256 amountAMin, uint256 amountBMin,
        address to, uint256 deadline
    ) external ensure(deadline) returns (uint256 amountA, uint256 amountB, uint256 liquidity) {
        (amountA, amountB) = _addLiquidity(tokenA, tokenB, amountADesired, amountBDesired, amountAMin, amountBMin);
        address pair = pairFor(VENUE_STACO, tokenA, tokenB);
        _safeTransferFrom(tokenA, msg.sender, pair, amountA);
        _safeTransferFrom(tokenB, msg.sender, pair, amountB);
        liquidity = IStacoPair(pair).mint(to);
    }

    function addLiquidityETH(
        address token, uint256 amountTokenDesired,
        uint256 amountTokenMin, uint256 amountETHMin,
        address to, uint256 deadline
    ) external payable ensure(deadline) returns (uint256 amountToken, uint256 amountETH, uint256 liquidity) {
        (amountToken, amountETH) = _addLiquidity(token, WETH, amountTokenDesired, msg.value, amountTokenMin, amountETHMin);
        address pair = pairFor(VENUE_STACO, token, WETH);
        _safeTransferFrom(token, msg.sender, pair, amountToken);
        IWETH(WETH).deposit{value: amountETH}();
        assert(IWETH(WETH).transfer(pair, amountETH));
        liquidity = IStacoPair(pair).mint(to);
        if (msg.value > amountETH) {
            (bool sent, ) = msg.sender.call{value: msg.value - amountETH}("");
            require(sent, "StacoRouter: ETH_REFUND_FAILED");
        }
    }

    function removeLiquidity(
        address tokenA, address tokenB, uint256 liquidity,
        uint256 amountAMin, uint256 amountBMin,
        address to, uint256 deadline
    ) public ensure(deadline) returns (uint256 amountA, uint256 amountB) {
        address pair = pairFor(VENUE_STACO, tokenA, tokenB);
        IStacoPair(pair).transferFrom(msg.sender, pair, liquidity);
        (uint256 amount0, uint256 amount1) = IStacoPair(pair).burn(to);
        (address t0, ) = _sortTokens(tokenA, tokenB);
        (amountA, amountB) = tokenA == t0 ? (amount0, amount1) : (amount1, amount0);
        require(amountA >= amountAMin, "StacoRouter: INSUFFICIENT_A_AMOUNT");
        require(amountB >= amountBMin, "StacoRouter: INSUFFICIENT_B_AMOUNT");
    }

    function removeLiquidityETH(
        address token, uint256 liquidity,
        uint256 amountTokenMin, uint256 amountETHMin,
        address to, uint256 deadline
    ) public ensure(deadline) returns (uint256 amountToken, uint256 amountETH) {
        (amountToken, amountETH) = removeLiquidity(token, WETH, liquidity, amountTokenMin, amountETHMin, address(this), deadline);
        _safeTransfer(token, to, amountToken);
        IWETH(WETH).withdraw(amountETH);
        (bool sent, ) = to.call{value: amountETH}("");
        require(sent, "StacoRouter: ETH_TRANSFER_FAILED");
    }

    function removeLiquidityETHSupportingFeeOnTransferTokens(
        address token, uint256 liquidity,
        uint256 amountTokenMin, uint256 amountETHMin,
        address to, uint256 deadline
    ) public ensure(deadline) returns (uint256 amountETH) {
        (, amountETH) = removeLiquidity(token, WETH, liquidity, amountTokenMin, amountETHMin, address(this), deadline);
        _safeTransfer(token, to, IERC20(token).balanceOf(address(this)));
        IWETH(WETH).withdraw(amountETH);
        (bool sent, ) = to.call{value: amountETH}("");
        require(sent, "StacoRouter: ETH_TRANSFER_FAILED");
    }
}
