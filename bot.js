require('./server');
require("dotenv").config();

const ethers = require("ethers");
const config = require('./config.json');
const { getTokenAndContract, getPairContract, getReserves, calculatePrice, simulate } = require('./helpers');
const Bottleneck = require('bottleneck');

// WebSocket provider — Sync event subscriptions require sub-block latency, HTTP polling missed too many windows
const provider = new ethers.providers.WebSocketProvider(process.env.PROVIDER_URL);

const { uFactory, uRouter, sFactory, sRouter, arbitrage } = require('./initialization');

const arbFor = process.env.ARB_FOR;
const arbAgainst = process.env.ARB_AGAINST;
const units = parseInt(process.env.UNITS);
const difference = parseFloat(process.env.PRICE_DIFFERENCE);
const amount = process.env.AMOUNT;

let uPair, sPair;
let isExecuting = false; // Guard flag — without this, overlapping Swap events would submit the same trade twice

// Rate limiter — concurrent Swap handlers without this would race each other and double-execute on the same opportunity
const limiter = new Bottleneck({
  maxConcurrent: 1,
  minTime: 1000 // 1 second
});

// WebSocket auto-reconnect — ethers has no built-in reconnect API, hooking _websocket.close is the only reliable way
function setupWebSocket() {
  provider._websocket.on('close', () => {
    console.log('WebSocket Closed');
    console.log('Reconnecting...');
    clearInterval(provider._websocket.pingInterval);
    provider._websocket.terminate();
    setupWebSocket();
  });
}
setupWebSocket();

// Add event listeners for all contract events
const setupEventListeners = () => {
  arbitrage.on('TradeExecuted', (token0, token1, amount, profit, event) => {
    console.log(`Trade Executed: ${ethers.utils.formatEther(amount)} from ${token0} to ${token1}, Profit: ${ethers.utils.formatEther(profit)}`);
  });

  arbitrage.on('TradeFailed', (token0, token1, amount, reason, event) => {
    console.log(`Trade Failed: ${ethers.utils.formatEther(amount)} from ${token0} to ${token1}, Reason: ${reason}`);
  });

  arbitrage.on('FlashLoanReceived', (token, amount, fee, event) => {
    console.log(`Flash Loan Received: ${ethers.utils.formatEther(amount)} of ${token}, Fee: ${ethers.utils.formatEther(fee)}`);
  });

  arbitrage.on('SwapExecuted', (dex, tokenIn, tokenOut, amountIn, amountOut, event) => {
    console.log(`Swap Executed on ${dex}: ${ethers.utils.formatEther(amountIn)} of ${tokenIn} for ${ethers.utils.formatEther(amountOut)} of ${tokenOut}`);
  });

  arbitrage.on('ProfitWithdrawn', (token, recipient, amount, event) => {
    console.log(`Profit Withdrawn: ${ethers.utils.formatEther(amount)} of ${token} to ${recipient}`);
  });
};

const main = async () => {
  try {
    setupEventListeners();

    const { token0Contract, token1Contract, token0, token1 } = await getTokenAndContract(arbFor, arbAgainst, provider);
    uPair = await getPairContract(uFactory, token0.address, token1.address, provider);
    sPair = await getPairContract(sFactory, token0.address, token1.address, provider);

    console.log(`uPair Address: ${uPair.address}`);
    console.log(`sPair Address: ${sPair.address}\n`);

    uPair.on('Swap', async () => {
      if (!isExecuting) {
        await limiter.schedule(() => checkAndExecute('Uniswap', token0, token1, token0Contract, token1Contract));
      }
    });

    sPair.on('Swap', async () => {
      if (!isExecuting) {
        await limiter.schedule(() => checkAndExecute('Sushiswap', token0, token1, token0Contract, token1Contract));
      }
    });

    console.log("Waiting for swap event...");
  } catch (error) {
    console.error("Error in main function:", error);
  }
};

const checkAndExecute = async (exchange, token0, token1, token0Contract, token1Contract) => {
  isExecuting = true;
  try {
    const priceDifference = await checkPrice(exchange, token0, token1);
    const routerPath = await determineDirection(priceDifference);

    if (!routerPath) {
      console.log(`No Arbitrage Currently Available\n`);
      return;
    }

    const isProfitable = await determineProfitability(routerPath, token0Contract, token0, token1);

    if (!isProfitable) {
      console.log(`No Profitable Arbitrage Available\n`);
      return;
    }

    await executeTrade(routerPath, token0Contract, token1Contract);
  } catch (error) {
    console.error(`Error in checkAndExecute for ${exchange}:`, error);
  } finally {
    isExecuting = false;
  }
};

const checkPrice = async (_exchange, _token0, _token1) => {
  try {
    console.log(`Swap Initiated on ${_exchange}, Checking Price...\n`);

    const currentBlock = await provider.getBlockNumber();

    const uPrice = await calculatePrice(uPair);
    const sPrice = await calculatePrice(sPair);

    const uFPrice = Number(uPrice).toFixed(units);
    const sFPrice = Number(sPrice).toFixed(units);
    const priceDifference = (((uFPrice - sFPrice) / sFPrice) * 100).toFixed(2);

    console.log(`Current Block: ${currentBlock}`);
    console.log(`-----------------------------------------`);
    console.log(`UNISWAP   | ${_token1.symbol}/${_token0.symbol}\t | ${uFPrice}`);
    console.log(`SUSHISWAP | ${_token1.symbol}/${_token0.symbol}\t | ${sFPrice}\n`);
    console.log(`Percentage Difference: ${priceDifference}%\n`);

    return priceDifference;
  } catch (error) {
    console.error("Error in checkPrice:", error);
    return 0;
  }
};

const determineDirection = async (_priceDifference) => {
  console.log(`Determining Direction...\n`);

  if (_priceDifference >= difference) {
    console.log(`Potential Arbitrage Direction:\n`);
    console.log(`Buy\t -->\t Uniswap`);
    console.log(`Sell\t -->\t Sushiswap\n`);
    return [uRouter, sRouter];
  } else if (_priceDifference <= -(difference)) {
    console.log(`Potential Arbitrage Direction:\n`);
    console.log(`Buy\t -->\t Sushiswap`);
    console.log(`Sell\t -->\t Uniswap\n`);
    return [sRouter, uRouter];
  } else {
    return null;
  }
};

const determineProfitability = async (_routerPath, _token0Contract, _token0, _token1) => {
  console.log(`Determining Profitability...\n`);

  try {
    const uReserves = await getReserves(uPair);
    const sReserves = await getReserves(sPair);

    let minAmount = BigInt(uReserves[0]) < BigInt(sReserves[0]) 
      ? BigInt(uReserves[0]) / BigInt(2) 
      : BigInt(sReserves[0]) / BigInt(2);

    const estimate = await _routerPath[0].getAmountsIn(minAmount, [_token0.address, _token1.address]);
    const result = await _routerPath[1].getAmountsOut(estimate[1], [_token1.address, _token0.address]);

    console.log(`Estimated amount of ${_token0.symbol} needed:`, ethers.utils.formatUnits(estimate[0], 'ether'));
    console.log(`Estimated amount of ${_token0.symbol} returned:`, ethers.utils.formatUnits(result[1], 'ether'));

    // simulate() call is the final profitability gate before touching the contract
    const { amountIn, amountOut } = await simulate(estimate[0], _routerPath, _token0, _token1);

    // Account for slippage
    const slippage = 0.005; // 0.5%
    const amountOutWithSlippage = amountOut * (1 - slippage);

    if (amountOutWithSlippage <= amountIn) {
      console.log('Trade not profitable after accounting for slippage');
      return false;
    }

    const profitAmount = amountOutWithSlippage - amountIn;
    console.log(`Potential profit: ${ethers.utils.formatUnits(profitAmount.toString(), 'ether')} ${_token0.symbol}`);

    // Check against minProfitThreshold
    const minProfitThreshold = await arbitrage.minProfitThreshold();
    if (ethers.BigNumber.from(profitAmount).lt(minProfitThreshold)) {
      console.log('Profit below threshold');
      return false;
    }

    return true;
  } catch (error) {
    console.error("Error in determineProfitability:", error);
    return false;
  }
};

async function approveTokenIfNeeded(token, spender, amount) {
  const account = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
  const allowance = await token.allowance(account.address, spender);
  if (allowance.lt(amount)) {
    console.log(`Approving ${await token.symbol()}...`);
    const tx = await token.connect(account).approve(spender, ethers.constants.MaxUint256);
    await tx.wait();
    console.log(`${await token.symbol()} approved`);
  }
}

const executeTrade = async (_routerPath, _token0Contract, _token1Contract) => {
  console.log(`Attempting Arbitrage...\n`);

  try {
    const account = new ethers.Wallet(process.env.PRIVATE_KEY, provider);

    const startOnUniswap = _routerPath[0].address === uRouter.address;

    // Approve tokens if needed
    await approveTokenIfNeeded(_token0Contract, arbitrage.address, ethers.utils.parseUnits(amount.toString(), 'ether'));
    await approveTokenIfNeeded(_token1Contract, arbitrage.address, ethers.utils.parseUnits(amount.toString(), 'ether'));

    // Estimate gas
    const gasEstimate = await arbitrage.estimateGas.executeTrade(
      startOnUniswap,
      _token0Contract.address,
      _token1Contract.address,
      ethers.utils.parseUnits(amount.toString(), 'ether')
    );
    const gasLimit = gasEstimate.mul(120).div(100); // Add 20% buffer

    // Get the latest gas price
    const gasPrice = await provider.getGasPrice();
    // 20% gas premium — flat base fee kept losing priority to other bots in the same block
    const adjustedGasPrice = gasPrice.mul(120).div(100);

    const tx = await arbitrage.connect(account).executeTrade(
      startOnUniswap,
      _token0Contract.address,
      _token1Contract.address,
      ethers.utils.parseUnits(amount.toString(), 'ether'),
      { 
        gasLimit: gasLimit,
        gasPrice: adjustedGasPrice
      }
    );

    console.log(`Transaction sent: ${tx.hash}`);
    const receipt = await tx.wait();
    console.log(`Transaction confirmed in block ${receipt.blockNumber}`);

    // Event logging is handled by the event listeners
  } catch (error) {
    console.error("Error in executeTrade:", error);
    console.error("Error details:", error.message);
    if (error.transaction) {
      console.error("Failed transaction details:", error.transaction);
      console.error("Transaction data:", error.transaction.data);
    }
  }
};

main();