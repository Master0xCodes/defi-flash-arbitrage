// complete-optimized-rate-limited-pair-finder.js

require('dotenv').config();
const ethers = require('ethers');
const Bottleneck = require('bottleneck');

const FACTORY_ABI = [
  "function allPairsLength() external view returns (uint)",
  "function allPairs(uint) external view returns (address)",
  "function getPair(address tokenA, address tokenB) external view returns (address pair)"
];

const PAIR_ABI = [
  "function token0() external view returns (address)",
  "function token1() external view returns (address)",
  "function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)"
];

const ERC20_ABI = [
  "function symbol() external view returns (string)",
  "function decimals() external view returns (uint8)"
];

let provider, uniswapFactory, sushiswapFactory;

// Initialize contracts
function initializeContracts() {
  provider = new ethers.providers.WebSocketProvider(process.env.PROVIDER_URL);
  uniswapFactory = new ethers.Contract(process.env.UNISWAP_FACTORY_ADDRESS, FACTORY_ABI, provider);
  sushiswapFactory = new ethers.Contract(process.env.SUSHISWAP_FACTORY_ADDRESS, FACTORY_ABI, provider);
}

// Bottleneck with reservoir — limits burst rate and enforces per-minute cap to stay inside QuikNode's rate limits
const limiter = new Bottleneck({
  maxConcurrent: 5,
  minTime: 200,
  reservoir: 50,
  reservoirRefreshAmount: 50,
  reservoirRefreshInterval: 60 * 1000
});

// Error handling for rate limiting
limiter.on("failed", async (error, jobInfo) => {
  if (error.message.includes("rate limit") && jobInfo.retryCount < 3) {
    console.log(`Rate limited, retrying after ${jobInfo.retryCount + 1} seconds`);
    return (jobInfo.retryCount + 1) * 1000;
  }
});

// 10k token minimum liquidity — below this the slippage from our arb trade itself erases the spread
const MIN_LIQUIDITY = ethers.utils.parseUnits("10000", "ether");

// Batch size 20 — balances throughput vs rate limit headroom, scanning one-by-one would take hours on 10k+ pairs
const BATCH_SIZE = 20;

async function getTokenInfo(tokenAddress) {
  return limiter.schedule(async () => {
    try {
      const token = new ethers.Contract(tokenAddress, ERC20_ABI, provider);
      const [symbol, decimals] = await Promise.all([token.symbol(), token.decimals()]);
      return { address: tokenAddress, symbol, decimals };
    } catch (error) {
      console.error(`Error fetching token info for ${tokenAddress}:`, error.message);
      return { address: tokenAddress, symbol: 'UNKNOWN', decimals: 18 };
    }
  });
}

async function checkPairLiquidity(pairAddress) {
  return limiter.schedule(async () => {
    try {
      const pair = new ethers.Contract(pairAddress, PAIR_ABI, provider);
      // Parallel fetch of token addresses and reserves — sequential adds 2 extra round trips per pair × thousands of pairs
      const [token0Address, token1Address, reserves] = await Promise.all([
        pair.token0(),
        pair.token1(),
        pair.getReserves()
      ]);
      return { token0Address, token1Address, reserves };
    } catch (error) {
      console.error(`Error checking liquidity for pair ${pairAddress}:`, error.message);
      return null;
    }
  });
}

async function processParseSlippage(pairAddress, index) {
  console.time(`Processing pair ${index}`);
  console.log(`\nProcessing Sushiswap pair ${index}: ${pairAddress}`);
  try {
    const pairInfo = await checkPairLiquidity(pairAddress);
    if (!pairInfo) return null;

    const { token0Address, token1Address, reserves } = pairInfo;
    const [reserve0, reserve1] = reserves;

    const [token0, token1] = await Promise.all([
      getTokenInfo(token0Address),
      getTokenInfo(token1Address)
    ]);

    console.log(`Sushiswap Pair ${index}: ${token0.symbol}-${token1.symbol}`);
    console.log(`  Liquidity: ${ethers.utils.formatUnits(reserve0, token0.decimals)} ${token0.symbol}, ${ethers.utils.formatUnits(reserve1, token1.decimals)} ${token1.symbol}`);

    if (reserve0.gte(MIN_LIQUIDITY) && reserve1.gte(MIN_LIQUIDITY)) {
      console.log(`  Sufficient liquidity found on Sushiswap`);
      return {
        token0,
        token1,
        pairAddress,
        liquidity: { reserve0, reserve1 }
      };
    } else {
      console.log(`  Insufficient liquidity on Sushiswap (Minimum required: ${ethers.utils.formatUnits(MIN_LIQUIDITY, "ether")} tokens)`);
    }
  } catch (error) {
    console.error(`Error processing Sushiswap pair ${pairAddress}:`, error.message);
  } finally {
    console.timeEnd(`Processing pair ${index}`);
  }
  return null;
}

async function findPairsWithLiquidity() {
  // Start from Sushiswap — it has fewer pairs than Uniswap so we filter first, then cross-check Uniswap only for matches
  const sushiPairsLength = await limiter.schedule(() => sushiswapFactory.allPairsLength());
  console.log(`Scanning ${sushiPairsLength} Sushiswap pairs...`);

  const viablePairs = [];

  for (let i = 0; i < sushiPairsLength; i += BATCH_SIZE) {
    const batch = Array.from({ length: Math.min(BATCH_SIZE, sushiPairsLength - i) }, (_, index) => i + index);
    const pairAddressPromises = batch.map(index => limiter.schedule(() => sushiswapFactory.allPairs(index)));
    const pairAddresses = await Promise.all(pairAddressPromises);

    const pairResults = await Promise.all(pairAddresses.map((address, index) => processParseSlippage(address, i + index)));

    for (const result of pairResults) {
      if (result) {
        const { token0, token1, pairAddress: sushiPairAddress, liquidity: sushiLiquidity } = result;
        console.log(`\nChecking Uniswap pair for ${token0.symbol}-${token1.symbol}`);
        const uniPairAddress = await limiter.schedule(() => uniswapFactory.getPair(token0.address, token1.address));

        if (uniPairAddress !== ethers.constants.AddressZero) {
          const uniLiquidity = await checkPairLiquidity(uniPairAddress);
          if (uniLiquidity) {
            console.log(`  Uniswap liquidity: ${ethers.utils.formatUnits(uniLiquidity.reserves[0], token0.decimals)} ${token0.symbol}, ${ethers.utils.formatUnits(uniLiquidity.reserves[1], token1.decimals)} ${token1.symbol}`);
            if (uniLiquidity.reserves[0].gte(MIN_LIQUIDITY) && uniLiquidity.reserves[1].gte(MIN_LIQUIDITY)) {
              viablePairs.push({
                token0,
                token1,
                uniswapPair: uniPairAddress,
                sushiswapPair: sushiPairAddress,
                uniswapLiquidity: { reserve0: uniLiquidity.reserves[0], reserve1: uniLiquidity.reserves[1] },
                sushiswapLiquidity: sushiLiquidity
              });
              console.log(`Found viable pair: ${token0.symbol}-${token1.symbol}`);
            } else {
              console.log(`  Insufficient liquidity on Uniswap (Minimum required: ${ethers.utils.formatUnits(MIN_LIQUIDITY, "ether")} tokens)`);
            }
          }
        } else {
          console.log(`  No Uniswap pair found`);
        }
      }
    }

    console.log(`\nProcessed ${Math.min((i + BATCH_SIZE), sushiPairsLength)}/${sushiPairsLength} pairs...`);
  }

  return viablePairs;
}

async function main() {
  console.time('Total execution time');
  
  // Initialize contracts
  initializeContracts();
  
  console.log("Searching for pairs with high liquidity on both Uniswap and Sushiswap...");
  console.log(`Minimum liquidity threshold: ${ethers.utils.formatUnits(MIN_LIQUIDITY, "ether")} tokens`);
  
  const pairs = await findPairsWithLiquidity();

  console.log("\nViable pairs for arbitrage:");
  pairs.forEach((pair, index) => {
    console.log(`\n${index + 1}. ${pair.token0.symbol}-${pair.token1.symbol}`);
    console.log(`   Token0: ${pair.token0.address}`);
    console.log(`   Token1: ${pair.token1.address}`);
    console.log(`   Uniswap Pair: ${pair.uniswapPair}`);
    console.log(`   Sushiswap Pair: ${pair.sushiswapPair}`);
    console.log(`   Uniswap Liquidity: ${ethers.utils.formatUnits(pair.uniswapLiquidity.reserve0, pair.token0.decimals)} ${pair.token0.symbol}, ${ethers.utils.formatUnits(pair.uniswapLiquidity.reserve1, pair.token1.decimals)} ${pair.token1.symbol}`);
    console.log(`   Sushiswap Liquidity: ${ethers.utils.formatUnits(pair.sushiswapLiquidity.reserve0, pair.token0.decimals)} ${pair.token0.symbol}, ${ethers.utils.formatUnits(pair.sushiswapLiquidity.reserve1, pair.token1.decimals)} ${pair.token1.symbol}`);
  });

  console.timeEnd('Total execution time');
}

main().catch((error) => {
  console.error("An error occurred:", error);
  process.exit(1);
});