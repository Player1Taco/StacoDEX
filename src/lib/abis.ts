import { parseAbi } from "viem";

export const routerAbi = parseAbi([
  "function WETH() view returns (address)",
  "function owner() view returns (address)",
  "function feeBps() view returns (uint16)",
  "function feeCollector() view returns (address)",
  "function VENUE_STACO() view returns (uint16)",
  "function venues(uint16) view returns (address factory, bytes32 initCodeHash)",
  "function pairFor(uint16 venueId, address tokenA, address tokenB) view returns (address)",
  "function getReserves(uint16 venueId, address tokenA, address tokenB) view returns (uint256 reserveA, uint256 reserveB)",
  "function quote(uint256 amountA, uint256 reserveA, uint256 reserveB) pure returns (uint256 amountB)",
  "function getAmountsOut(uint16 venueId, uint256 amountIn, address[] path) view returns (uint256[] amounts)",
  "function getAmountsIn(uint16 venueId, uint256 amountOut, address[] path) view returns (uint256[] amounts)",
  "function quoteExactIn(uint16 venueId, uint256 amountIn, address[] path) view returns (uint256 feeAmount, uint256[] amounts)",
  "function quoteExactOut(uint16 venueId, uint256 amountOut, address[] path) view returns (uint256 grossAmountIn, uint256 feeAmount, uint256[] amounts)",
  "function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId) returns (uint256[] amounts)",
  "function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId) payable returns (uint256[] amounts)",
  "function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId) returns (uint256[] amounts)",
  "function swapTokensForExactTokens(uint256 amountOut, uint256 amountInMax, address[] path, address to, uint256 deadline, uint16 venueId) returns (uint256[] amounts)",
  "function swapTokensForExactETH(uint256 amountOut, uint256 amountInMax, address[] path, address to, uint256 deadline, uint16 venueId) returns (uint256[] amounts)",
  "function swapETHForExactTokens(uint256 amountOut, address[] path, address to, uint256 deadline, uint16 venueId) payable returns (uint256[] amounts)",
  "function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId)",
  "function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId) payable",
  "function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId)",
  "function addLiquidity(address tokenA, address tokenB, uint256 amountADesired, uint256 amountBDesired, uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline) returns (uint256 amountA, uint256 amountB, uint256 liquidity)",
  "function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity)",
  "function removeLiquidity(address tokenA, address tokenB, uint256 liquidity, uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline) returns (uint256 amountA, uint256 amountB)",
  "function removeLiquidityETH(address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) returns (uint256 amountToken, uint256 amountETH)",
  "function removeLiquidityETHSupportingFeeOnTransferTokens(address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) returns (uint256 amountETH)",
  "event SwapWithFee(address indexed sender, address indexed tokenIn, address indexed tokenOut, address recipient, uint16 venueId, uint256 amountIn, uint256 amountOut, uint256 feeAmount)",
  "event VenueSet(uint16 indexed venueId, address factory, bytes32 initCodeHash)",
]);

export const factoryAbi = parseAbi([
  "function getPair(address tokenA, address tokenB) view returns (address)",
  "function allPairs(uint256) view returns (address)",
  "function allPairsLength() view returns (uint256)",
  "function createPair(address tokenA, address tokenB) returns (address)",
  "function pairCodeHash() view returns (bytes32)",
  "event PairCreated(address indexed token0, address indexed token1, address pair, uint256)",
]);

export const pairAbi = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
  "function symbol() view returns (string)",
]);

export const erc20Abi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function transferFrom(address from, address to, uint256 amount) returns (bool)",
]);
