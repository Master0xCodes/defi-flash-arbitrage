const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();

  console.log("Deploying contracts with the account:", deployer.address);

  const MockBalancerVault = await hre.ethers.getContractFactory("MockBalancerVault");
  const mockBalancerVault = await MockBalancerVault.deploy();
  await mockBalancerVault.deployed();
  console.log("MockBalancerVault deployed to:", mockBalancerVault.address);

  const OptimizedArbitrage = await hre.ethers.getContractFactory("OptimizedArbitrage");
  const optimizedArbitrage = await OptimizedArbitrage.deploy(
    mockBalancerVault.address,
    "0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F", // SushiSwap router
    "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D", // Uniswap router
    hre.ethers.utils.parseEther("0.1") // minProfitThreshold
  );
  await optimizedArbitrage.deployed();
  console.log("OptimizedArbitrage deployed to:", optimizedArbitrage.address);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });