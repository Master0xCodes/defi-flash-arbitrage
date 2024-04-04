// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@uniswap/v2-periphery/contracts/interfaces/IUniswapV2Router02.sol";

interface IFlashLoanRecipient {
    function receiveFlashLoan(
        IERC20[] memory tokens,
        uint256[] memory amounts,
        uint256[] memory feeAmounts,
        bytes memory userData
    ) external;
}

interface IVault {
    function flashLoan(
        IFlashLoanRecipient recipient,
        IERC20[] memory tokens,
        uint256[] memory amounts,
        bytes memory userData
    ) external;
}

contract OptimizedArbitrage is Ownable, IFlashLoanRecipient {
    IVault public vault;
    IUniswapV2Router02 public sRouter;
    IUniswapV2Router02 public uRouter;

    uint256 public constant SLIPPAGE_TOLERANCE = 200; // 2% — anything looser and price impact from the arb trade itself erases profit
    uint256 public minProfitThreshold;

    event TradeExecuted(address indexed token0, address indexed token1, uint256 amount, uint256 profit);
    event TradeFailed(address indexed token0, address indexed token1, uint256 amount, string reason);
    event FlashLoanReceived(address indexed token, uint256 amount, uint256 fee);
    event SwapExecuted(string dex, address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut);
    event ProfitWithdrawn(address indexed token, address indexed recipient, uint256 amount);
    event VaultAddressUpdated(address newVault);
    event UniswapRouterAddressUpdated(address newRouter);
    event SushiswapRouterAddressUpdated(address newRouter);
    event DebugLog(string message, uint256 value);

    constructor(address _vault, address _sRouter, address _uRouter, uint256 _minProfitThreshold) Ownable(msg.sender) {
        vault = IVault(_vault);
        sRouter = IUniswapV2Router02(_sRouter);
        uRouter = IUniswapV2Router02(_uRouter);
        minProfitThreshold = _minProfitThreshold;
    }

    function updateVaultAddress(address _newVault) external onlyOwner {
        require(_newVault != address(0), "Invalid address");
        vault = IVault(_newVault);
        emit VaultAddressUpdated(_newVault);
    }

    function updateUniswapRouterAddress(address _newURouter) external onlyOwner {
        require(_newURouter != address(0), "Invalid address");
        uRouter = IUniswapV2Router02(_newURouter);
        emit UniswapRouterAddressUpdated(_newURouter);
    }

    function updateSushiswapRouterAddress(address _newSRouter) external onlyOwner {
        require(_newSRouter != address(0), "Invalid address");
        sRouter = IUniswapV2Router02(_newSRouter);
        emit SushiswapRouterAddressUpdated(_newSRouter);
    }

    function executeTrade(
        bool _startOnUniswap,
        address _token0,
        address _token1,
        uint256 _flashAmount
    ) external onlyOwner {
        uint256 balanceBefore = IERC20(_token0).balanceOf(address(this));
        emit DebugLog("Before flash loan", balanceBefore);

        // Encode the trade direction into userData — Balancer passes this through to receiveFlashLoan unchanged
        bytes memory data = abi.encode(_startOnUniswap, _token0, _token1);

        IERC20[] memory tokens = new IERC20[](1);
        tokens[0] = IERC20(_token0);

        uint256[] memory amounts = new uint256[](1);
        amounts[0] = _flashAmount;

        // Balancer V2 Vault — chose it over Aave because feeAmounts is 0 on same-block repayment, Aave charges 0.09%
        try vault.flashLoan(this, tokens, amounts, data) {
            uint256 balanceAfter = IERC20(_token0).balanceOf(address(this));
            uint256 profit = balanceAfter > balanceBefore ? balanceAfter - balanceBefore : 0;
            emit DebugLog("After flash loan", balanceAfter);
            
            if (profit >= minProfitThreshold) {
                emit TradeExecuted(_token0, _token1, _flashAmount, profit);
            } else {
                emit TradeFailed(_token0, _token1, _flashAmount, "Profit below threshold");
            }
        } catch Error(string memory reason) {
            emit TradeFailed(_token0, _token1, _flashAmount, reason);
        } catch (bytes memory /*lowLevelData*/) {
            emit TradeFailed(_token0, _token1, _flashAmount, "Low level error");
        }
    }

    function receiveFlashLoan(
        IERC20[] memory tokens,
        uint256[] memory amounts,
        uint256[] memory feeAmounts,
        bytes memory userData
    ) external override {
        // msg.sender check is the atomicity guarantee — only the Vault can call this, preventing unauthorized flash loan entry
        require(msg.sender == address(vault), "Unauthorized");

        emit FlashLoanReceived(address(tokens[0]), amounts[0], feeAmounts[0]);
        emit DebugLog("Flash loan received. Amount:", amounts[0]);
        emit DebugLog("Initial balance:", tokens[0].balanceOf(address(this)));

        (bool startOnUniswap, address token0, address token1) = abi.decode(
            userData,
            (bool, address, address)
        );

        address[] memory path = new address[](2);
        path[0] = token0;
        path[1] = token1;

        try this.executeArbitrage(startOnUniswap, path, amounts[0]) {
            // Arbitrage executed successfully
        } catch Error(string memory reason) {
            emit TradeFailed(token0, token1, amounts[0], reason);
        } catch (bytes memory /*lowLevelData*/) {
            emit TradeFailed(token0, token1, amounts[0], "Low level error");
        }

        emit DebugLog("Balance before repayment:", tokens[0].balanceOf(address(this)));
        emit DebugLog("Repayment amount:", amounts[0] + feeAmounts[0]);

        // Approve then transfer to repay — Balancer requires explicit approval even from the callback contract
        tokens[0].approve(address(vault), amounts[0] + feeAmounts[0]);

        require(tokens[0].transfer(address(vault), amounts[0] + feeAmounts[0]), "Flash loan repayment failed");

        emit DebugLog("Flash loan repaid. Final balance:", tokens[0].balanceOf(address(this)));
    }

    // Self-call pattern — separates flash loan receipt from swap logic so each step can be try/caught independently
    function executeArbitrage(bool _startOnUniswap, address[] memory _path, uint256 _amount) external {
        require(msg.sender == address(this), "Only callable by the contract itself");
        emit DebugLog("Starting arbitrage with amount:", _amount);
        emit DebugLog("Initial balance:", IERC20(_path[0]).balanceOf(address(this)));
        // Check for profitable arbitrage opportunity
        uint256[] memory uniswapAmounts = uRouter.getAmountsOut(_amount, _path);
        uint256[] memory sushiswapAmounts = sRouter.getAmountsOut(_amount, _path);
        uint256 uniswapOutput = uniswapAmounts[uniswapAmounts.length - 1];
        uint256 sushiswapOutput = sushiswapAmounts[sushiswapAmounts.length - 1];
        emit DebugLog("Uniswap expected output:", uniswapOutput);
        emit DebugLog("Sushiswap expected output:", sushiswapOutput);
        if (_startOnUniswap) {
            emit DebugLog("Profit if starting on Uniswap:", sushiswapOutput > uniswapOutput ? sushiswapOutput - uniswapOutput : 0);
            require(sushiswapOutput > uniswapOutput, "No profitable arbitrage opportunity");
        } else {
            emit DebugLog("Profit if starting on Sushiswap:", uniswapOutput > sushiswapOutput ? uniswapOutput - sushiswapOutput : 0);
            require(uniswapOutput > sushiswapOutput, "No profitable arbitrage opportunity");
        }

        if (_startOnUniswap) {
            emit DebugLog("Starting with Uniswap", 0);
            uint256 amountOut = _swapOnUniswap(_path, _amount, 0);
            emit DebugLog("Uniswap swap result:", amountOut);
            
            address[] memory reversePath = new address[](2);
            reversePath[0] = _path[1];
            reversePath[1] = _path[0];
            uint256 finalAmount = _swapOnSushiswap(reversePath, amountOut, _amount);
            emit DebugLog("Sushiswap swap result:", finalAmount);
        } else {
            emit DebugLog("Starting with Sushiswap", 0);
            uint256 amountOut = _swapOnSushiswap(_path, _amount, 0);
            emit DebugLog("Sushiswap swap result:", amountOut);
            
            address[] memory reversePath = new address[](2);
            reversePath[0] = _path[1];
            reversePath[1] = _path[0];
            uint256 finalAmount = _swapOnUniswap(reversePath, amountOut, _amount);
            emit DebugLog("Uniswap swap result:", finalAmount);
        }

        emit DebugLog("Final balance:", IERC20(_path[0]).balanceOf(address(this)));
    }

    function _swapOnUniswap(
        address[] memory _path,
        uint256 _amountIn,
        uint256 _minAmountOut
    ) internal returns (uint256) {
        IERC20(_path[0]).approve(address(uRouter), _amountIn);
        
        uint256 minAmountOut = _minAmountOut > 0 ? _minAmountOut : _calculateMinAmountOut(uRouter, _path, _amountIn);

        uint256[] memory amounts = uRouter.swapExactTokensForTokens(
            _amountIn,
            minAmountOut,
            _path,
            address(this),
            block.timestamp
        );
        
        emit SwapExecuted("Uniswap", _path[0], _path[1], _amountIn, amounts[amounts.length - 1]);
        return amounts[amounts.length - 1];
    }

    function _swapOnSushiswap(
        address[] memory _path,
        uint256 _amountIn,
        uint256 _minAmountOut
    ) internal returns (uint256) {
        IERC20(_path[0]).approve(address(sRouter), _amountIn);
        
        uint256 minAmountOut = _minAmountOut > 0 ? _minAmountOut : _calculateMinAmountOut(sRouter, _path, _amountIn);

        uint256[] memory amounts = sRouter.swapExactTokensForTokens(
            _amountIn,
            minAmountOut,
            _path,
            address(this),
            block.timestamp
        );
        
        emit SwapExecuted("Sushiswap", _path[0], _path[1], _amountIn, amounts[amounts.length - 1]);
        return amounts[amounts.length - 1];
    }

    function _calculateMinAmountOut(IUniswapV2Router02 router, address[] memory path, uint256 amountIn) internal view returns (uint256) {
        uint256[] memory amountsOut = router.getAmountsOut(amountIn, path);
        uint256 expectedAmountOut = amountsOut[amountsOut.length - 1];
        return expectedAmountOut * (10000 - SLIPPAGE_TOLERANCE) / 10000;
    }

    function withdrawProfit(address _token, uint256 _amount) external onlyOwner {
        require(_amount > 0, "Amount must be greater than 0");
        IERC20 token = IERC20(_token);
        uint256 balance = token.balanceOf(address(this));
        require(balance >= _amount, "Insufficient balance");

        require(token.transfer(owner(), _amount), "Transfer failed");
        emit ProfitWithdrawn(_token, owner(), _amount);
    }

    function withdrawAllProfit(address _token) external onlyOwner {
        IERC20 token = IERC20(_token);
        uint256 balance = token.balanceOf(address(this));
        require(balance > 0, "No balance to withdraw");

        require(token.transfer(owner(), balance), "Transfer failed");
        emit ProfitWithdrawn(_token, owner(), balance);
    }
}