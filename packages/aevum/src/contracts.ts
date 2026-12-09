import { parseAbi, type Address } from "viem";

/** tUSD8 on Aevum testnet: a USDC-style token (FiatTokenV2) with 6 decimals, EIP-2612 and EIP-3009. */
export const TUSD8_ADDRESS: Address = "0x456569838f1d43009A91ebA4263147Afd7233483";
export const TUSD8_DECIMALS = 6;

/** EIP-712 domain of tUSD8. MockUSD8 (local) uses the same name and version. */
export function tusd8Domain(chainId: number, verifyingContract: Address) {
  return { name: "tUSD8", version: "2", chainId, verifyingContract } as const;
}

export const erc20Abi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

export const eip3009Abi = parseAbi([
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "function receiveWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
]);

/** ABI of contracts/src/Checkout.sol (kit example, kept for reference/tests). */
export const checkoutAbi = parseAbi([
  "function token() view returns (address)",
  "function merchant() view returns (address)",
  "function pay(bytes32 orderId, uint256 amount)",
  "function payWithAuthorization(bytes32 orderId, address from, uint256 amount, uint256 validAfter, uint256 validBefore, uint8 v, bytes32 r, bytes32 s)",
  "function authorizationNonce(bytes32 orderId) view returns (bytes32)",
  "function isPaid(bytes32 orderId) view returns (bool)",
  "function paymentOf(bytes32 orderId) view returns ((address payer, uint64 paidAt, uint256 amount))",
  "event Paid(bytes32 indexed orderId, address indexed payer, uint256 amount)",
  "error AlreadyPaid(bytes32 orderId)",
  "error ZeroAmount()",
  "error ZeroAddress()",
]);

/** ABI of contracts/src/PayeeRegistry.sol. */
export const registryAbi = parseAbi([
  "function register(string displayName, string handle)",
  "function updateDisplayName(string newName)",
  "function release()",
  "function nameOf(address account) view returns (string)",
  "function handleOf(address account) view returns (string)",
  "function addressOfHandle(string handle) view returns (address)",
  "function isRegistered(address account) view returns (bool)",
  "function nameMatches(address account, string expectedName) view returns (bool)",
  "event PayeeRegistered(address indexed account, string handle)",
  "event PayeeNameUpdated(address indexed account)",
  "event PayeeReleased(address indexed account)",
  "error AlreadyRegistered(address account)",
  "error NotRegistered(address account)",
  "error HandleTaken(string handle)",
  "error InvalidHandle(string handle)",
  "error InvalidDisplayName()",
]);

/** ABI of contracts/src/SurePay.sol. Status enum: 0 Pending, 1 Funded, 2 Claimed, 3 Refunded, 4 Cancelled. */
export const surePayAbi = parseAbi([
  "function token() view returns (address)",
  "function registry() view returns (address)",
  "function createRequest(address payer, uint256 amount, bytes32 salt, uint64 expiresAt) returns (bytes32 requestId)",
  "function authorizationNonce(bytes32 requestId) view returns (bytes32)",
  "function fundWithAuthorization(bytes32 requestId, uint256 validAfter, uint256 validBefore, uint8 v, bytes32 r, bytes32 s)",
  "function fundWithPermit(bytes32 requestId, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function claim(bytes32 requestId)",
  "function refund(bytes32 requestId)",
  "function cancel(bytes32 requestId)",
  "function requestOf(bytes32 requestId) view returns ((address payee, address payer, uint256 amount, uint64 expiresAt, uint8 status, bytes32 confirmedNameHash))",
  "event RequestCreated(bytes32 indexed requestId, address indexed payee, address indexed payer, uint256 amount, uint64 expiresAt)",
  "event RequestFunded(bytes32 indexed requestId, bytes32 confirmedNameHash)",
  "event RequestClaimed(bytes32 indexed requestId)",
  "event RequestRefunded(bytes32 indexed requestId)",
  "event RequestCancelled(bytes32 indexed requestId)",
  "error PayeeNotRegistered(address payee)",
  "error ZeroAmount()",
  "error ZeroAddress()",
  "error RequestAlreadyExists(bytes32 requestId)",
  "error RequestNotFound(bytes32 requestId)",
  "error RequestNotPending(bytes32 requestId)",
  "error RequestNotFunded(bytes32 requestId)",
  "error RequestExpired(bytes32 requestId)",
  "error RequestNotExpired(bytes32 requestId)",
  "error NotPayee(address caller)",
  "error NotPayer(address caller)",
  "error NotPayeeOrPayer(address caller)",
  "error EmptyRegisteredName(address payee)",
  "error ReentrancyGuardReentrantCall()",
  "error SafeERC20FailedOperation(address token)",
]);
