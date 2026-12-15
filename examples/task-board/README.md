# SIC Read-Only Task Board

A zero-dependency, static read-only web viewer for the live **SICEscrow** contract on Base mainnet (`0x6a156bb17046cb941b79ac7691b242163f98a472`).

- **No wallet connect, no private keys, no backend, no third-party scripts, no tracking.**
- **Block-pinned batching via Multicall3** (`0xcA11bde05977b3631167028862bE2a173976CA11`) with automatic fallback to JSON-RPC batching, fetching `eth_blockNumber`, contract metadata, and all tasks at one consistent block.
- **Resilient RPC failover**: defaults to `https://mainnet.base.org` with automatic retry/backoff and fallback to `https://base-rpc.publicnode.com` and `https://1rpc.io/base`, plus a configurable custom RPC URL input.
- **Full task visibility**: shows Task ID, Status, USDC amount (6 decimals; settled tasks clearly labeled because `SICEscrow` zeroes `task.amount` on settlement), Deadline (UTC + relative time), Poster, Worker, `specHash` (with one-click copy), status filter pills, search, and BaseScan links.

## Run Locally

Serve `examples/task-board/` with any static HTTP server (ES modules require HTTP rather than `file://`):

```bash
cd examples/task-board
python3 -m http.server 8080
# or: npx serve .
```

Then open `http://localhost:8080`.

## Deploy to GitHub Pages

1. Push this repository (or your fork) to GitHub.
2. Go to **Settings → Pages → Build and deployment → Source: Deploy from a branch** (`main` / root).
3. Open `https://<your-username>.github.io/sic-escrow/examples/task-board/`.

No build step or environment variables are needed.

## Verification & Tests

Run the unit tests and live Base mainnet contract integration test (Node.js 18+):

```bash
node --test examples/task-board/test.mjs
```

To run only the offline unit tests without network calls:

```bash
SKIP_LIVE_RPC=1 node --test examples/task-board/test.mjs
```

## License

MIT — see [LICENSE](./LICENSE).
