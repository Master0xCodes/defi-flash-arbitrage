# defi-flash-arbitrage

**Phase 1: The Foundation** — Part of the [defi-flashloan-system](https://github.com/Master0xCodes/defi-flashloan-system) three-phase DeFi arbitrage project.

**Status: 🟢 Production — Smart contract deployed to Ethereum mainnet**

Ethereum arbitrage system that monitors Uniswap V2 and Sushiswap for price discrepancies, then executes trades atomically using Balancer V2 flash loans — requiring zero upfront capital. Includes the full FLARBTEST contract evolution (8 iterations), the production-deployed `OptimizedArbitrage` contract, rate-limited pair discovery, and a Hardhat test suite with mainnet fork testing.

## Why I Built This

I started learning Solidity in August 2023 with a specific goal: build a flash loan arbitrage contract that could profit from price differences between Uniswap and Sushiswap without putting any of my own capital at risk. I didn't have a CS background — I learned by reading contracts on Etherscan, working through Remix IDE, and systematically iterating on my own code until things worked.

This repo is Phase 1 of that journey. It covers the 8-iteration FLARBTEST development arc that ended with a verified mainnet deployment in mid 2024.

## Smart Contract Evolution

I iterated through 8 versions before the contract was good enough to deploy. The full history is in `contracts/evolution/`:

| Version | File | Lines | Key Change |
|---------|------|-------|-----------|
| v1 | FLARBTEST2.sol | 126 | Original `Arbitrage` — Balancer flash loan, Uniswap + Sushiswap, Ownable |
| v2 | FLARBTEST3.sol | 130 | Renamed to `OptimizedArbitrage`, added Pausable, events, lifecycle functions |
| v3 | FLARBTEST4.sol | 181 | Inline interfaces, try/catch error handling, executeArbitrage self-call pattern |
| v4 | FLARBTEST5.sol | 279 | Slippage tolerance, execution delay, profitability checks, pending trades |
| v5 | FLARBTEST6.sol | 313 | ReentrancyGuard, configurable parameters with bounds checking |
| v6 | FLARBTEST7.sol | 339 | Custom errors, calldata optimization, \_ensureApproval — peak complexity |
| v7 | FLARBTEST8.sol | 196 | **Major refactor** — stripped execution delay, back to direct trades |
| v8 | FLARB8DPLY.sol | 217 | Deployment-ready: mutable vault/router addresses, pragma ^0.8.20 |

The arc — grow, grow, grow, then strip back to essentials — was the most important thing I learned in this phase. FLARBTEST7 at 339 lines was bloated. FLARB8DPLY at 217 lines had everything that mattered: try/catch, slippage protection, profit threshold, the self-call pattern — and nothing that didn't.

## Mainnet Deployment

**Contract:** [`0x468a785aa0f4f23aab8fc76a4ece08be6a9e8edf`](https://etherscan.io/address/0x468a785aa0f4f23aab8fc76a4ece08be6a9e8edf) — verified on Etherscan

**Deployer:** [`0xF4823Bb7781a7C131612a8887Ab5100d824727E4`](https://etherscan.io/address/0xF4823Bb7781a7C131612a8887Ab5100d824727E4)

Deployed mid 2024 after the FLARB8DPLY iteration. `contracts/OptimizedArbitrage.sol` is the production version — identical to FLARB8DPLY.sol. Full deployment record in [DEPLOYMENTS.md](DEPLOYMENTS.md).

## Architecture

```
WebSocket RPC (QuikNode/Alchemy)
        │
   bot.js — subscribes to Sync events on all tracked pairs
        │  initialization.js  ← contract + factory setup
        │  helpers.js         ← price calc, token lookup, pair utilities
        ▼
   Price comparison: Uniswap reserve math vs. Sushiswap reserve math
        │
   Spread > PRICE_DIFFERENCE threshold?
        │  server.js — Express HTTP status endpoint (port 5000)
        ▼
   OptimizedArbitrage.sol — executeArbitrage()
        │  Balancer V2 Vault → receiveFlashLoan() callback
        │  Swap DEX A → Swap DEX B → repay Vault
        │  Profit withdrawn to owner wallet
        ▼
   complete-optimized-rate-limited-pair-finder.js
        Bottleneck rate limiter (5 concurrent, 200ms spacing)
        Scans Uniswap + Sushiswap factory for high-liquidity pairs
```

## How It Works

1. Owner calls `executeTrade(startOnUniswap, token0, token1, flashAmount)`
2. Contract requests flash loan from Balancer V2 Vault (zero fee on same-block repayment)
3. In `receiveFlashLoan()` callback: executes swap on DEX A → swap on DEX B
4. Profit is verified against `minProfitThreshold` before repaying Vault
5. `withdrawProfit()` sends net profit to owner wallet

The self-call pattern — `this.executeArbitrage()` inside the flash loan callback — wraps swap logic in an independent try/catch boundary. A failed swap emits `TradeFailed` and exits cleanly rather than reverting the entire callback.

## Quick Start

```bash
git clone https://github.com/Master0xCodes/defi-flash-arbitrage.git
cd defi-flash-arbitrage
npm install && cd hardhat && npm install && cd ..
cp .env.example .env   # fill in PROVIDER_URL, FORK_URL, PRIVATE_KEY, ARBITRAGE_CONTRACT_ADDRESS
npm run deploy         # compile + deploy contract to local Hardhat network
npm start              # start the arbitrage bot
```

## Testing

```bash
# Run Hardhat unit tests (MockBalancerVault + MockUniswapPair)
npm test

# Run mainnet fork integration test (impersonates whale, creates 1% price gap)
npm run fork-test
```

The fork test (`scripts/FLTEST.js`):
1. Forks mainnet at a fixed block via `hardhat_reset`
2. Impersonates a whale wallet to hold TOKEN_A and TOKEN_B
3. Manually skews one pool's reserves to create a 1% arbitrage gap
4. Calls `executeArbitrage()` and verifies profit is captured

## Key Challenges & What I Learned

- **Flash loan repayment approval is a hidden gotcha.** The contract has to `approve()` the Balancer Vault before it can transfer tokens back — even from within the callback. This wasn't caught by mock tests, only by the mainnet fork test.
- **The self-call pattern has an access control trap.** Wrapping swap logic in `this.executeArbitrage()` gives a separate try/catch boundary, but it creates an externally-callable function. Getting the `msg.sender == address(this)` guard right took a few iterations.
- **Concurrent Swap events race without a lock.** Without the `isExecuting` boolean, two near-simultaneous `Sync` events from each pair would both pass the profitability check and submit duplicate transactions. I added the lock after seeing this happen in testing.
- **The grow-then-strip arc was the real lesson.** I kept adding features through v6, then realized in v7 that the contract was over-engineered. The execution delay pattern (added in v5) was two blocks of front-running "protection" that added complexity and gas cost for no real benefit. Stripping it out in v7 made the code simpler and faster.
- **Mock tests pass where fork tests catch real bugs.** Unit tests with `MockBalancerVault` and `MockUniswapPair` gave good control-flow coverage, but they couldn't replicate real token approval behavior or actual reserve math. The fork test at a fixed block is what I'd actually trust before deploying with real capital.
- **Mainnet deployment cost forces discipline.** Each FLARBTEST iteration was free to iterate in Remix. The moment I was spending real ETH to deploy, I read every line three times and my approach to testing got serious.

## Tech Stack

- **Solidity 0.8.20** — `OptimizedArbitrage.sol` flash loan receiver + swap executor
- **Ethers.js v5** — WebSocket provider, contract interaction
- **Balancer V2 Vault** — zero-fee flash loan source
- **Uniswap V2 / Sushiswap** — price monitoring and swap execution
- **Hardhat** — contract compilation, deployment, mainnet fork testing
- **Bottleneck** — rate limiter for pair discovery RPC calls
- **Express** — lightweight HTTP status server
- **OpenZeppelin** — `Ownable`, `Pausable` contract base classes

## Files

| Path | Purpose |
|------|---------|
| `contracts/OptimizedArbitrage.sol` | Production arbitrage contract (mainnet deployed) |
| `contracts/evolution/` | FLARBTEST v1–v8 iteration history |
| `contracts/IUniswapV2Interfaces.sol` | Interface definitions |
| `contracts/MockBalancerVault.sol` | Test flash loan mock |
| `contracts/MockUniswapPair.sol` | Test DEX pair mock |
| `bot.js` | WebSocket price monitor + trade executor |
| `server.js` | Express HTTP status endpoint |
| `initialization.js` | Factory and contract initialization |
| `helpers.js` | Price calculation, token lookup, pair utilities |
| `config.json` | Contract addresses and configuration |
| `arbitrageABI.json` | Arbitrage contract ABI |
| `complete-optimized-rate-limited-pair-finder.js` | Rate-limited pair discovery tool |
| `hardhat/` | Hardhat project (compile, deploy, test) |
| `scripts/FLTEST.js` | Mainnet fork integration test |
| `DEPLOYMENTS.md` | Deployment record and evolution table |

## Environment Variables

| Variable | Description |
|----------|-------------|
| `PROVIDER_URL` | WebSocket RPC for bot price monitoring |
| `FORK_URL` | HTTP RPC for Hardhat mainnet fork |
| `PRIVATE_KEY` | Bot wallet private key — never commit |
| `ARBITRAGE_CONTRACT_ADDRESS` | Deployed contract address |
| `ARB_FOR` / `ARB_AGAINST` | Token pair addresses |
| `PRICE_DIFFERENCE` | Minimum spread to trigger (e.g. `0.01` = 1%) |
| `AMOUNT` | Flash loan amount in wei |
| `UNISWAP_FACTORY_ADDRESS` | Uniswap V2 factory |
| `SUSHISWAP_FACTORY_ADDRESS` | Sushiswap factory |

## Related Repositories

This is Phase 1 of a 3-phase DeFi flash loan system:

- **[defi-flashloan-system](https://github.com/Master0xCodes/defi-flashloan-system)** — Architecture overview and complete contract archive across all phases
- **[defi-arbitrage-bots](https://github.com/Master0xCodes/defi-arbitrage-bots)** — Phase 2: BOSSFL family contracts + 4 bot architectures (WebSocket, block listener, 0x aggregator, multicall)
- **[defi-scanner-toolkit](https://github.com/Master0xCodes/defi-scanner-toolkit)** — Phase 3: 17 series + modular DEX scanners and SwapStep[] executor

## License

MIT
