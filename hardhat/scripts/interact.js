const hre = require("hardhat"); 
 
async function main() { 
  const OptimizedArbitrage = await hre.ethers.getContractFactory("OptimizedArbitrage"); 
  const optimizedArbitrage = await OptimizedArbitrage.attach("DEPLOYED_CONTRACT_ADDRESS"); 
 
  const DAI = "0x6B175474E89094C44Da98b954EedeAC495271d0F"; 
  const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"; 
 
  const tx = await optimizedArbitrage.executeTrade( 
    true, // _startOnUniswap 
    DAI, 
    USDC, 
    hre.ethers.utils.parseEther("1000") 
  ); 
 
  await tx.wait(); 
  console.log("Trade executed:", tx.hash); 
} 
 
main() 
  .then(() => process.exit(0)) 
  .catch((error) => { 
    console.error(error); 
    process.exit(1); 
  }); 
