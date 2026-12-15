import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CONTRACT_ADDRESS,
  MULTICALL3_ADDRESS,
  decodeAggregate3,
  decodeString,
  decodeTask,
  encodeAggregate3,
  encodeGetTaskCall,
  formatRelativeTime,
  formatUsdc,
  formatUtc,
  loadBoardData,
  padAddress,
  padUint256,
} from "./sic-rpc.mjs";

test("formatUsdc formats 6-decimal raw units accurately", () => {
  assert.equal(formatUsdc(0n), "0.00");
  assert.equal(formatUsdc(5_000_000n), "5.00");
  assert.equal(formatUsdc(14_925_000n), "14.925");
  assert.equal(formatUsdc(1n), "0.000001");
});

test("formatUtc and formatRelativeTime render readable timestamps", () => {
  const nowMs = Date.UTC(2026, 11, 15, 0, 0, 0);
  assert.equal(formatUtc(1797694408), "2026-12-19 15:33:28 UTC");
  assert.equal(formatRelativeTime(Math.floor(nowMs / 1000) + 90000, nowMs), "in 1d 1h");
  assert.equal(formatRelativeTime(Math.floor(nowMs / 1000) + 900, nowMs), "in 15m");
  assert.equal(formatRelativeTime(Math.floor(nowMs / 1000) - 900, nowMs), "15m ago");
  assert.equal(formatRelativeTime(Math.floor(nowMs / 1000) - 7200, nowMs), "2h ago");
});

test("decodeTask parses all 11 fields of SICEscrow.Task", () => {
  const poster = "0xbfca846b085c94c490488d036735ce903da2faaa";
  const worker = "0x0000000000000000000000000000000000000000";
  const specHash = "a".repeat(64);
  const zeroHash = "0".repeat(64);
  const encoded =
    "0x" +
    padAddress(poster) +
    padAddress(worker) +
    padUint256(15_000_000n) + // 15 USDC
    padUint256(1797694408) +
    padUint256(1797000000) +
    padUint256(0) +
    padUint256(50) +
    padUint256(1) + // Open
    specHash +
    zeroHash +
    zeroHash;

  const task = decodeTask(7, encoded);
  assert.equal(task.id, 7);
  assert.equal(task.status, "Open");
  assert.equal(task.isTerminal, false);
  assert.equal(task.amountUsdc, "15.00");
  assert.equal(task.poster, poster);
  assert.equal(task.worker, null);
  assert.equal(task.feeBpsSnapshot, 50);
  assert.equal(task.specHash, "0x" + specHash);
});

test("encodeAggregate3 produces valid Multicall3 selector and payload", () => {
  const calldata = encodeAggregate3([
    { target: DEFAULT_CONTRACT_ADDRESS, allowFailure: true, callData: encodeGetTaskCall(1) },
  ]);
  assert.ok(calldata.startsWith("0x82ad56cb"));
  assert.ok(calldata.toLowerCase().includes(DEFAULT_CONTRACT_ADDRESS.slice(2)));
});

test("loadBoardData falls back to secondary RPC on 429 rate-limit", async () => {
  let calls = 0;
  const verPayload =
    "0x" +
    padUint256(32) +
    padUint256(15) +
    Buffer.from("SICEscrow-0.3.0").toString("hex").padEnd(64, "0");
  assert.equal(decodeString(verPayload), "SICEscrow-0.3.0");

  const mockFetch = async (url, init) => {
    calls++;
    if (url === "https://rpc-1.test") {
      return new Response("Too Many Requests", { status: 429 });
    }
    const body = JSON.parse(init.body);
    if (!Array.isArray(body) && body.method === "eth_blockNumber") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x4284f00" }), { status: 200 });
    }
    // Force fallback from Multicall3 to JSON-RPC batch on rpc-2
    if (!Array.isArray(body) && body.params?.[0]?.to === MULTICALL3_ADDRESS) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x" }), { status: 200 });
    }
    // Return JSON-RPC batch out of order to verify id-based matching and pinned block tag
    assert.equal(body[0].params[1], "0x4284f00");
    return new Response(
      JSON.stringify([
        { jsonrpc: "2.0", id: 5, result: "0x" + padUint256(0) },
        { jsonrpc: "2.0", id: 2, result: "0x" + padUint256(1) },
        { jsonrpc: "2.0", id: 4, result: "0x" + padUint256(50) },
        { jsonrpc: "2.0", id: 1, result: verPayload },
        { jsonrpc: "2.0", id: 3, result: "0x" + padUint256(0) },
      ]),
      { status: 200 },
    );
  };

  const data = await loadBoardData({
    rpcUrls: ["https://rpc-1.test", "https://rpc-2.test"],
    fetchImpl: mockFetch,
  });
  assert.equal(data.rpcUrl, "https://rpc-2.test");
  assert.equal(data.batchMode, "jsonrpc-batch");
  assert.equal(data.blockNumber, 0x4284f00);
  assert.equal(data.version, "SICEscrow-0.3.0");
  assert.equal(data.nextTaskId, 1);
  assert.equal(data.tasks.length, 0);
  assert.ok(calls >= 3);
});

test("live Base mainnet check reads SICEscrow-0.3.0 and tasks 1..4 via Multicall3", async () => {
  if (process.env.SKIP_LIVE_RPC === "1") return;
  const data = await loadBoardData();
  assert.equal(data.contractAddress, DEFAULT_CONTRACT_ADDRESS);
  assert.equal(data.version, "SICEscrow-0.3.0");
  assert.ok(typeof data.blockNumber === "number" && data.blockNumber > 0);
  assert.ok(data.nextTaskId >= 5, `expected nextTaskId >= 5, got ${data.nextTaskId}`);
  assert.ok(data.tasks.length >= 4, `expected at least 4 tasks, got ${data.tasks.length}`);
  assert.equal(data.tasks[0].id, 1);
  assert.equal(data.tasks[0].status, "Accepted");
  assert.ok(data.tasks[0].specHash.startsWith("0x") && data.tasks[0].specHash.length === 66);
});
