const ethers = require("ethers");
require("dotenv").config();

const config = require('./config.json');
const IUniswapV2Router02 = require('@uniswap/v2-periphery/build/IUniswapV2Router02.json');
const IUniswapV2Factory = require("@uniswap/v2-core/build/IUniswapV2Factory.json");

const provider = new ethers.providers.WebSocketProvider(process.env.PROVIDER_URL);

const uFactory = new ethers.Contract(config.uniswap.v2.factoryAddress, IUniswapV2Factory.abi, provider);
const uRouter = new ethers.Contract(config.uniswap.v2.routerAddress, IUniswapV2Router02.abi, provider);
const sFactory = new ethers.Contract(config.sushiswap.factoryAddress, IUniswapV2Factory.abi, provider);
const sRouter = new ethers.Contract(config.sushiswap.routerAddress, IUniswapV2Router02.abi, provider);

const arbitrageABI = require('./arbitrageABI.json');
const arbitrage = new ethers.Contract(process.env.ARBITRAGE_CONTRACT_ADDRESS, arbitrageABI, provider);

module.exports = {
  provider,
  uFactory,
  uRouter,
  sFactory,
  sRouter,
  arbitrage,
  network: config.network,
  arbFor: config.arbForAddress,
  arbAgainst: config.arbAgainstAddress
};