require("@nomiclabs/hardhat-waffle");
require("dotenv").config();

module.exports = {
  solidity: "0.8.20",
  paths: {
    root: '..',              // repo root — contracts/ is a child of this
    sources: 'contracts',
    tests: 'hardhat/test',
    scripts: 'hardhat/scripts',
    cache: 'hardhat/cache',
    artifacts: 'hardhat/artifacts',
  },
  networks: {
    hardhat: {
      ...(process.env.FORK_URL ? {
        forking: {
          url: process.env.FORK_URL,
          blockNumber: 18391200
        },
        chainId: 1, // Ensures forked network is recognized as mainnet
      } : {}),
    },
  },
  mocha: {
    timeout: 100000
  }
};