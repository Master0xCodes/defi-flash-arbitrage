# Mainnet Deployment

## OptimizedArbitrage (FLARBV1.0)

**Contract Address:** [0x468a785aa0f4f23aab8fc76a4ece08be6a9e8edf](https://etherscan.io/address/0x468a785aa0f4f23aab8fc76a4ece08be6a9e8edf)

**Status:** ✅ Verified on Etherscan

**Deployer Wallet:** [0xF4823Bb7781a7C131612a8887Ab5100d824727E4](https://etherscan.io/address/0xF4823Bb7781a7C131612a8887Ab5100d824727E4)

## The Evolution Path

This deployed contract is the result of 8 iterations of the FLARBTEST series. The complete evolution is preserved in `contracts/evolution/`:

| Version | File | Lines | Notes |
|---------|------|-------|-------|
| v1 | FLARBTEST2.sol | 126 | Original `Arbitrage` contract |
| v2 | FLARBTEST3.sol | 130 | Renamed to `OptimizedArbitrage` |
| v3 | FLARBTEST4.sol | 181 | Added swap routing |
| v4 | FLARBTEST5.sol | 279 | Multi-hop support |
| v5 | FLARBTEST6.sol | 313 | Added safety patterns |
| v6 | FLARBTEST7.sol | 339 | Peak complexity |
| v7 | FLARBTEST8.sol | 196 | **Refactored smaller** — stripped unnecessary complexity |
| v8 | FLARB8DPLY.sol | 217 | Deployment-ready |

The deployed `OptimizedArbitrage.sol` in `contracts/` matches FLARB8DPLY.sol — this is what was actually pushed to mainnet.

## Related Repositories

This is Phase 1 of a 3-phase DeFi flash loan system. For the complete story:
- **[defi-flashloan-system](https://github.com/Master0xCodes/defi-flashloan-system)** — Architecture overview and complete contract archive
- **[defi-arbitrage-bots](https://github.com/Master0xCodes/defi-arbitrage-bots)** — Phase 2: BOSSFL family + 4 bot architectures
- **[defi-scanner-toolkit](https://github.com/Master0xCodes/defi-scanner-toolkit)** — Phase 3: 17 series + modular scanners/executors
