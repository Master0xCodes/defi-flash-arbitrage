const { ethers } = require("hardhat");
const { impersonateAccount } = require("@nomicfoundation/hardhat-network-helpers");

// Your contract ABI
const YOUR_CONTRACT_ABI = [{"inputs":[{"internalType":"address","name":"_vault","type":"address"},{"internalType":"address","name":"_sRouter","type":"address"},{"internalType":"address","name":"_uRouter","type":"address"},{"internalType":"uint256","name":"_minProfitThreshold","type":"uint256"}],"stateMutability":"nonpayable","type":"constructor"},{"inputs":[{"internalType":"address","name":"owner","type":"address"}],"name":"OwnableInvalidOwner","type":"error"},{"inputs":[{"internalType":"address","name":"account","type":"address"}],"name":"OwnableUnauthorizedAccount","type":"error"},{"anonymous":false,"inputs":[{"indexed":true,"internalType":"address","name":"token","type":"address"},{"indexed":false,"internalType":"uint256","name":"amount","type":"uint256"},{"indexed":false,"internalType":"uint256","name":"fee","type":"uint256"}],"name":"FlashLoanReceived","type":"event"},{"anonymous":false,"inputs":[{"indexed":true,"internalType":"address","name":"previousOwner","type":"address"},{"indexed":true,"internalType":"address","name":"newOwner","type":"address"}],"name":"OwnershipTransferred","type":"event"},{"anonymous":false,"inputs":[{"indexed":false,"internalType":"address","name":"account","type":"address"}],"name":"Paused","type":"event"},{"anonymous":false,"inputs":[{"indexed":true,"internalType":"address","name":"token","type":"address"},{"indexed":true,"internalType":"address","name":"recipient","type":"address"},{"indexed":false,"internalType":"uint256","name":"amount","type":"uint256"}],"name":"ProfitWithdrawn","type":"event"},{"anonymous":false,"inputs":[{"indexed":false,"internalType":"address","name":"newRouter","type":"address"}],"name":"SushiswapRouterAddressUpdated","type":"event"},{"anonymous":false,"inputs":[{"indexed":false,"internalType":"string","name":"dex","type":"string"},{"indexed":true,"internalType":"address","name":"tokenIn","type":"address"},{"indexed":true,"internalType":"address","name":"tokenOut","type":"address"},{"indexed":false,"internalType":"uint256","name":"amountIn","type":"uint256"},{"indexed":false,"internalType":"uint256","name":"amountOut","type":"uint256"}],"name":"SwapExecuted","type":"event"},{"anonymous":false,"inputs":[{"indexed":true,"internalType":"address","name":"token0","type":"address"},{"indexed":true,"internalType":"address","name":"token1","type":"address"},{"indexed":false,"internalType":"uint256","name":"amount","type":"uint256"},{"indexed":false,"internalType":"uint256","name":"profit","type":"uint256"}],"name":"TradeExecuted","type":"event"},{"anonymous":false,"inputs":[{"indexed":true,"internalType":"address","name":"token0","type":"address"},{"indexed":true,"internalType":"address","name":"token1","type":"address"},{"indexed":false,"internalType":"uint256","name":"amount","type":"uint256"},{"indexed":false,"internalType":"string","name":"reason","type":"string"}],"name":"TradeFailed","type":"event"},{"anonymous":false,"inputs":[{"indexed":false,"internalType":"address","name":"newRouter","type":"address"}],"name":"UniswapRouterAddressUpdated","type":"event"},{"anonymous":false,"inputs":[{"indexed":false,"internalType":"address","name":"account","type":"address"}],"name":"Unpaused","type":"event"},{"anonymous":false,"inputs":[{"indexed":false,"internalType":"address","name":"newVault","type":"address"}],"name":"VaultAddressUpdated","type":"event"},{"inputs":[],"name":"SLIPPAGE_TOLERANCE","outputs":[{"internalType":"uint256","name":"","type":"uint256"}],"stateMutability":"view","type":"function"},{"inputs":[{"internalType":"bool","name":"_startOnUniswap","type":"bool"},{"internalType":"address[]","name":"_path","type":"address[]"},{"internalType":"uint256","name":"_amount","type":"uint256"}],"name":"executeArbitrage","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[{"internalType":"bool","name":"_startOnUniswap","type":"bool"},{"internalType":"address","name":"_token0","type":"address"},{"internalType":"address","name":"_token1","type":"address"},{"internalType":"uint256","name":"_flashAmount","type":"uint256"}],"name":"executeTrade","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[],"name":"minProfitThreshold","outputs":[{"internalType":"uint256","name":"","type":"uint256"}],"stateMutability":"view","type":"function"},{"inputs":[],"name":"owner","outputs":[{"internalType":"address","name":"","type":"address"}],"stateMutability":"view","type":"function"},{"inputs":[],"name":"pause","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[],"name":"paused","outputs":[{"internalType":"bool","name":"","type":"bool"}],"stateMutability":"view","type":"function"},{"inputs":[{"internalType":"contract IERC20[]","name":"tokens","type":"address[]"},{"internalType":"uint256[]","name":"amounts","type":"uint256[]"},{"internalType":"uint256[]","name":"feeAmounts","type":"uint256[]"},{"internalType":"bytes","name":"userData","type":"bytes"}],"name":"receiveFlashLoan","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[],"name":"renounceOwnership","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[],"name":"sRouter","outputs":[{"internalType":"contract IUniswapV2Router02","name":"","type":"address"}],"stateMutability":"view","type":"function"},{"inputs":[{"internalType":"address","name":"newOwner","type":"address"}],"name":"transferOwnership","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[],"name":"uRouter","outputs":[{"internalType":"contract IUniswapV2Router02","name":"","type":"address"}],"stateMutability":"view","type":"function"},{"inputs":[],"name":"unpause","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[{"internalType":"address","name":"_newSRouter","type":"address"}],"name":"updateSushiswapRouterAddress","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[{"internalType":"address","name":"_newURouter","type":"address"}],"name":"updateUniswapRouterAddress","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[{"internalType":"address","name":"_newVault","type":"address"}],"name":"updateVaultAddress","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[],"name":"vault","outputs":[{"internalType":"contract IVault","name":"","type":"address"}],"stateMutability":"view","type":"function"},{"inputs":[{"internalType":"address","name":"_token","type":"address"}],"name":"withdrawAllProfit","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[{"internalType":"address","name":"_token","type":"address"},{"internalType":"uint256","name":"_amount","type":"uint256"}],"name":"withdrawProfit","outputs":[],"stateMutability":"nonpayable","type":"function"}];

// Addresses
const UNISWAP_FACTORY = "0xc9f18c25Cfca2975d6eD18Fc63962EBd1083e978";
const SUSHISWAP_FACTORY = "0x734583f62Bb6ACe3c9bA9bd5A53143CA2Ce8C55A";
const TOKEN_A = "0x7b79995e5f793A07Bc00c21412e50Ecae098E7f9"; // arbForAddress
const TOKEN_B = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238"; // arbAgainstAddress
const YOUR_CONTRACT_ADDRESS = "0x468A785aa0f4f23aaB8fC76a4ece08Be6a9e8eDF"; // arbitrageContractAddress

const PAIR_ABI = [
  "function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)",
  "function swap(uint amount0Out, uint amount1Out, address to, bytes calldata data) external",
  "function sync() external"
];

async function main() {
  require('dotenv').config({ path: '../.env' });
  const PROVIDER_URL = process.env.PROVIDER_URL;
  if (!PROVIDER_URL) throw new Error('PROVIDER_URL is not set in .env');

  // Use RPC endpoint from environment
  const provider = new ethers.providers.WebSocketProvider(PROVIDER_URL);

  // Connect Hardhat to the provider
  await network.provider.request({
    method: "hardhat_reset",
    params: [{
      forking: {
        jsonRpcUrl: PROVIDER_URL,
      },
    }],
  });

  // Get signers
  const [deployer] = await ethers.getSigners();

  // Impersonate a whale account (you may need to find a suitable account on Sepolia)
  const whaleAddress = await findWhaleAddress(provider, TOKEN_A, TOKEN_B);
  await impersonateAccount(whaleAddress);
  const whale = await ethers.getSigner(whaleAddress);

  // Get contract instances
  const yourContract = new ethers.Contract(YOUR_CONTRACT_ADDRESS, YOUR_CONTRACT_ABI, deployer);
  const uniswapFactory = await ethers.getContractAt("IUniswapV2Factory", UNISWAP_FACTORY);
  const sushiswapFactory = await ethers.getContractAt("IUniswapV2Factory", SUSHISWAP_FACTORY);

  // Get pair addresses
  const uniswapPairAddress = await uniswapFactory.getPair(TOKEN_A, TOKEN_B);
  const sushiswapPairAddress = await sushiswapFactory.getPair(TOKEN_A, TOKEN_B);

  console.log("Uniswap Pair Address:", uniswapPairAddress);
  console.log("Sushiswap Pair Address:", sushiswapPairAddress);

  const uniswapPair = new ethers.Contract(uniswapPairAddress, PAIR_ABI, deployer);
  const sushiswapPair = new ethers.Contract(sushiswapPairAddress, PAIR_ABI, deployer);

  // Get initial reserves
  const [uniReserve0, uniReserve1, ] = await uniswapPair.getReserves();
  const [sushiReserve0, sushiReserve1, ] = await sushiswapPair.getReserves();

  console.log("Initial Uniswap reserves:", uniReserve0.toString(), uniReserve1.toString());
  console.log("Initial Sushiswap reserves:", sushiReserve0.toString(), sushiReserve1.toString());

  // Calculate 1% difference
  const diffAmount = uniReserve0.div(100);

  // Manipulate Sushiswap reserves to create a 1% difference
  await sushiswapPair.connect(whale).swap(diffAmount, 0, whale.address, "0x");
  await sushiswapPair.connect(whale).sync();

  // Get new reserves
  const [newUniReserve0, newUniReserve1, ] = await uniswapPair.getReserves();
  const [newSushiReserve0, newSushiReserve1, ] = await sushiswapPair.getReserves();

  console.log("New Uniswap reserves:", newUniReserve0.toString(), newUniReserve1.toString());
  console.log("New Sushiswap reserves:", newSushiReserve0.toString(), newSushiReserve1.toString());

  // Calculate and log the price difference
  const uniPrice = newUniReserve1.mul(ethers.utils.parseEther("1")).div(newUniReserve0);
  const sushiPrice = newSushiReserve1.mul(ethers.utils.parseEther("1")).div(newSushiReserve0);
  const priceDiff = Math.abs(uniPrice.sub(sushiPrice).mul(100).div(uniPrice));

  console.log(`Price difference: ${priceDiff}%`);

  // Simulate flash loan
  const flashLoanAmount = ethers.utils.parseUnits("1000", 18); // 1000 units of TOKEN_A

  // Transfer some ETH to your contract for gas
  await whale.sendTransaction({
    to: YOUR_CONTRACT_ADDRESS,
    value: ethers.utils.parseEther("1"),
  });

  // Execute flash loan
  const tx = await yourContract.connect(deployer).executeTrade(
    true, // _startOnUniswap
    TOKEN_A,
    TOKEN_B,
    flashLoanAmount
  );

  const receipt = await tx.wait();
  console.log("Flash loan simulation executed:", receipt.transactionHash);

  // Log gas used
  console.log("Gas used:", receipt.gasUsed.toString());

  // Close the WebSocket connection
  provider.disconnect();
}

async function findWhaleAddress(provider, tokenA, tokenB) {
  const tokenAContract = new ethers.Contract(tokenA, ["function balanceOf(address) view returns (uint256)"], provider);
  const tokenBContract = new ethers.Contract(tokenB, ["function balanceOf(address) view returns (uint256)"], provider);
  
  // You may need to implement a more sophisticated method to find a whale
  // This is a simple example that checks the first 100 accounts
  for (let i = 1; i <= 100; i++) {
    const address = ethers.Wallet.createRandom().address;
    const balanceA = await tokenAContract.balanceOf(address);
    const balanceB = await tokenBContract.balanceOf(address);
    if (balanceA.gt(ethers.utils.parseEther("1000")) && balanceB.gt(ethers.utils.parseEther("1000"))) {
      return address;
    }
  }
  throw new Error("Could not find a suitable whale address");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });