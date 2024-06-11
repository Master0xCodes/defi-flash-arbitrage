const { expect } = require("chai"); 
const { ethers } = require("hardhat"); 
 
describe("OptimizedArbitrage", function () { 
  let optimizedArbitrage, mockBalancerVault, owner, dai, usdc; 
  const DAI = "0x6B175474E89094C44Da98b954EedeAC495271d0F"; 
  const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"; 
 
  before(async function () { 
    [owner] = await ethers.getSigners(); 
 
    const MockBalancerVault = await ethers.getContractFactory("MockBalancerVault"); 
    mockBalancerVault = await MockBalancerVault.deploy(); 
    await mockBalancerVault.deployed(); 
 
    const OptimizedArbitrage = await ethers.getContractFactory("OptimizedArbitrage"); 
    optimizedArbitrage = await OptimizedArbitrage.deploy( 
      mockBalancerVault.address, 
      "0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F", // SushiSwap router 
      "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D", // Uniswap router 
      ethers.utils.parseEther("0.1") 
    ); 
    await optimizedArbitrage.deployed(); 
 
    dai = await ethers.getContractAt("IERC20", DAI); 
    usdc = await ethers.getContractAt("IERC20", USDC); 
  }); 
 
  it("should execute a profitable trade", async function () { 
    // Impersonate a whale account 
    await hre.network.provider.request({ 
      method: "hardhat_impersonateAccount", 
      params: ["0x47ac0Fb4F2D84898e4D9E7b4DaB3C24507a6D503"], // Binance hot wallet 
    }); 
    const whale = await ethers.getSigner("0x47ac0Fb4F2D84898e4D9E7b4DaB3C24507a6D503"); 
 
    // Transfer some DAI to our contract 
    await dai.connect(whale).transfer(optimizedArbitrage.address, ethers.utils.parseEther("10000")); 
 
    // Create price difference 
    await hre.network.provider.request({ 
      method: "hardhat_setStorageAt", 
      params: [ 
        DAI, 
        "0x" + (2).toString(16).padStart(64, "0"), 
        "0x" + ethers.utils.parseEther("1.05").toString(16).padStart(64, "0"), 
      ], 
    }); 
 
    // Execute the trade 
    await expect(optimizedArbitrage.executeTrade( 
      true, 
      DAI, 
      USDC, 
      ethers.utils.parseEther("10000") 
    )).to.emit(optimizedArbitrage, "TradeExecuted"); 
 
    // Check for profit
  });
}); 
