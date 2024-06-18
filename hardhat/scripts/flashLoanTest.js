const hre = require("hardhat");
const { ethers } = hre;

// Configuration for mainnet fork
const CONFIG = {
    USDC_ADDRESS: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    DAI_ADDRESS: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
    UNISWAP_ROUTER: "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D",
    SUSHISWAP_ROUTER: "0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F",
    UNISWAP_FACTORY: "0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f",
    FLASH_LOAN_AMOUNT: ethers.utils.parseUnits("100000", 6), // 100,000 USDC
    WHALE_ADDRESS: "0x47ac0Fb4F2D84898e4D9E7b4DaB3C24507a6D503", // Binance hot wallet
};

async function deployContracts() {
    const [deployer] = await ethers.getSigners();

    console.log("Deploying contracts with the account:", deployer.address);

    const MockBalancerVault = await ethers.getContractFactory("MockBalancerVault");
    const mockBalancerVault = await MockBalancerVault.deploy();
    await mockBalancerVault.deployed();
    console.log("MockBalancerVault deployed to:", mockBalancerVault.address);

    const MockUniswapPair = await ethers.getContractFactory("MockUniswapPair");
    const mockUniswapPair = await MockUniswapPair.deploy(CONFIG.USDC_ADDRESS, CONFIG.DAI_ADDRESS);
    await mockUniswapPair.deployed();
    console.log("MockUniswapPair deployed to:", mockUniswapPair.address);

    const OptimizedArbitrage = await ethers.getContractFactory("OptimizedArbitrage");
    const optimizedArbitrage = await OptimizedArbitrage.deploy(
        mockBalancerVault.address,
        CONFIG.SUSHISWAP_ROUTER,
        CONFIG.UNISWAP_ROUTER,
        ethers.utils.parseEther("0.01") // minProfitThreshold
    );
    await optimizedArbitrage.deployed();
    console.log("OptimizedArbitrage deployed to:", optimizedArbitrage.address);

    return { mockBalancerVault, mockUniswapPair, optimizedArbitrage };
}

async function getContracts(mockBalancerVaultAddress, mockUniswapPairAddress, optimizedArbitrageAddress) {
    const OptimizedArbitrage = await ethers.getContractFactory("OptimizedArbitrage");
    const optimizedArbitrage = OptimizedArbitrage.attach(optimizedArbitrageAddress);
    
    const MockBalancerVault = await ethers.getContractFactory("MockBalancerVault");
    const mockBalancerVault = MockBalancerVault.attach(mockBalancerVaultAddress);
    
    const MockUniswapPair = await ethers.getContractFactory("MockUniswapPair");
    const mockUniswapPair = MockUniswapPair.attach(mockUniswapPairAddress);
    
    const usdc = await ethers.getContractAt("IERC20", CONFIG.USDC_ADDRESS);
    const dai = await ethers.getContractAt("IERC20", CONFIG.DAI_ADDRESS);
    
    return { optimizedArbitrage, mockBalancerVault, mockUniswapPair, usdc, dai };
}

async function manipulateUniswapPrice(mockUniswapPair, priceChangeFactor) {
    const [reserve0, reserve1] = await mockUniswapPair.getReserves();
    console.log("Original reserves:", ethers.utils.formatUnits(reserve0, 6), "USDC,", ethers.utils.formatUnits(reserve1, 18), "DAI");

    const newReserve0 = reserve0.mul(priceChangeFactor).div(100);
    const newReserve1 = reserve1.mul(100).div(priceChangeFactor);

    await mockUniswapPair.setReserves(newReserve0, newReserve1);

    const [newReserve0After, newReserve1After] = await mockUniswapPair.getReserves();
    console.log("Updated reserves:", ethers.utils.formatUnits(newReserve0After, 6), "USDC,", ethers.utils.formatUnits(newReserve1After, 18), "DAI");

    if (newReserve0After.eq(reserve0) && newReserve1After.eq(reserve1)) {
        throw new Error("Failed to manipulate Uniswap price");
    }
}

async function runFlashLoanTest() {
    const { mockBalancerVault, mockUniswapPair, optimizedArbitrage } = await deployContracts();

    // Get contract instances
    const contracts = await getContracts(mockBalancerVault.address, mockUniswapPair.address, optimizedArbitrage.address);
    const { usdc, dai } = contracts;

    // Impersonate whale account
    await hre.network.provider.request({
        method: "hardhat_impersonateAccount",
        params: [CONFIG.WHALE_ADDRESS],
    });
    const whale = await ethers.getSigner(CONFIG.WHALE_ADDRESS);

    // Fund MockBalancerVault with USDC
    await usdc.connect(whale).transfer(mockBalancerVault.address, CONFIG.FLASH_LOAN_AMOUNT);
    console.log("MockBalancerVault funded with", ethers.utils.formatUnits(CONFIG.FLASH_LOAN_AMOUNT, 6), "USDC");

    // Check initial balances
    const initialVaultBalance = await usdc.balanceOf(mockBalancerVault.address);
    console.log("Initial vault balance:", ethers.utils.formatUnits(initialVaultBalance, 6), "USDC");

    // Set allowances
    await mockBalancerVault.approve(CONFIG.USDC_ADDRESS, optimizedArbitrage.address, CONFIG.FLASH_LOAN_AMOUNT);
    console.log("Allowance set for OptimizedArbitrage");

    // Approve routers to spend tokens from OptimizedArbitrage
    await usdc.connect(whale).approve(CONFIG.UNISWAP_ROUTER, ethers.constants.MaxUint256);
    await usdc.connect(whale).approve(CONFIG.SUSHISWAP_ROUTER, ethers.constants.MaxUint256);
    await dai.connect(whale).approve(CONFIG.UNISWAP_ROUTER, ethers.constants.MaxUint256);
    await dai.connect(whale).approve(CONFIG.SUSHISWAP_ROUTER, ethers.constants.MaxUint256);
    console.log("Routers approved to spend tokens from OptimizedArbitrage");

    // Manipulate Uniswap price
    const priceChangeFactor = 120; // 20% price difference
    await manipulateUniswapPrice(mockUniswapPair, priceChangeFactor);
    console.log("Uniswap price manipulated to create arbitrage opportunity");

    // Execute flash loan
    try {
        console.log("Executing flash loan with amount:", ethers.utils.formatUnits(CONFIG.FLASH_LOAN_AMOUNT, 6), "USDC");
        
        const tx = await optimizedArbitrage.executeTrade(
            true, // _startOnUniswap
            CONFIG.USDC_ADDRESS,
            CONFIG.DAI_ADDRESS,
            CONFIG.FLASH_LOAN_AMOUNT
        );

        console.log("Flash loan transaction sent. Waiting for confirmation...");
        const receipt = await tx.wait();
        console.log("Flash loan executed. Transaction hash:", receipt.transactionHash);
        console.log("Gas used:", receipt.gasUsed.toString());

        // Process events
        for (const event of receipt.events) {
            if (event.event === "TradeExecuted") {
                console.log("Trade executed successfully!");
                console.log("Profit:", ethers.utils.formatUnits(event.args.profit, 6), "USDC");
            } else if (event.event === "TradeFailed") {
                console.log("Trade failed:");
                console.log("  Token0:", event.args.token0);
                console.log("  Token1:", event.args.token1);
                console.log("  Amount:", ethers.utils.formatUnits(event.args.amount, 6), "USDC");
                console.log("  Reason:", event.args.reason);
            } else if (event.event === "FlashLoanReceived") {
                console.log("Flash loan received:");
                console.log("  Token:", event.args.token);
                console.log("  Amount:", ethers.utils.formatUnits(event.args.amount, 6), "USDC");
                console.log("  Fee:", ethers.utils.formatUnits(event.args.fee, 6), "USDC");
            } else if (event.event === "SwapExecuted") {
                console.log("Swap executed:");
                console.log("  DEX:", event.args.dex);
                console.log("  TokenIn:", event.args.tokenIn);
                console.log("  TokenOut:", event.args.tokenOut);
                console.log("  AmountIn:", ethers.utils.formatUnits(event.args.amountIn, 6), "USDC");
                console.log("  AmountOut:", ethers.utils.formatUnits(event.args.amountOut, 18), "DAI");
            } else if (event.event === "DebugLog") {
                console.log("Debug Log:");
                console.log("  Message:", event.args.message);
                console.log("  Value:", ethers.utils.formatUnits(event.args.value, 6), "USDC");
            }
        }

        // Check final balances
        const finalVaultBalance = await usdc.balanceOf(mockBalancerVault.address);
        const finalArbitrageBalance = await usdc.balanceOf(optimizedArbitrage.address);
        console.log("Final vault balance:", ethers.utils.formatUnits(finalVaultBalance, 6), "USDC");
        console.log("Final arbitrage contract balance:", ethers.utils.formatUnits(finalArbitrageBalance, 6), "USDC");

    } catch (error) {
        console.error("Error executing flash loan:", error.message);
    }

    // Log contract addresses for reference
    console.log("Contract Addresses:");
    console.log("MockBalancerVault:", mockBalancerVault.address);
    console.log("MockUniswapPair:", mockUniswapPair.address);
    console.log("OptimizedArbitrage:", optimizedArbitrage.address);
    console.log("USDC:", CONFIG.USDC_ADDRESS);
    console.log("DAI:", CONFIG.DAI_ADDRESS);
    console.log("Uniswap Router:", CONFIG.UNISWAP_ROUTER);
    console.log("Sushiswap Router:", CONFIG.SUSHISWAP_ROUTER);
}

runFlashLoanTest()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });