// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface IFlashLoanRecipient {
    function receiveFlashLoan(
        IERC20[] memory tokens,
        uint256[] memory amounts,
        uint256[] memory feeAmounts,
        bytes memory userData
    ) external;
}

contract MockBalancerVault {
    mapping(address => mapping(address => uint256)) public allowances;

    event FlashLoanInitiated(address recipient, address[] tokens, uint256[] amounts);
    event FlashLoanCompleted(address recipient, address[] tokens, uint256[] amounts);
    event TokenApproved(address token, address spender, uint256 amount);

    function flashLoan(
        IFlashLoanRecipient recipient,
        IERC20[] memory tokens,
        uint256[] memory amounts,
        bytes memory userData
    ) external {
        address[] memory tokenAddresses = new address[](tokens.length);
        for (uint i = 0; i < tokens.length; i++) {
            tokenAddresses[i] = address(tokens[i]);
        }
        emit FlashLoanInitiated(address(recipient), tokenAddresses, amounts);

        for (uint i = 0; i < tokens.length; i++) {
            uint256 balanceBefore = tokens[i].balanceOf(address(this));
            require(tokens[i].transfer(address(recipient), amounts[i]), "Transfer to recipient failed");

            uint256[] memory feeAmounts = new uint256[](tokens.length);
            recipient.receiveFlashLoan(tokens, amounts, feeAmounts, userData);

            uint256 balanceAfter = tokens[i].balanceOf(address(this));
            require(balanceAfter >= balanceBefore, "Flash loan not repaid");
        }

        emit FlashLoanCompleted(address(recipient), tokenAddresses, amounts);
    }

    function approve(address token, address spender, uint256 amount) external {
        allowances[token][spender] = amount;
        IERC20(token).approve(spender, amount);
        emit TokenApproved(token, spender, amount);
    }

    function checkAllowance(address token, address spender) external view returns (uint256) {
        return allowances[token][spender];
    }
}