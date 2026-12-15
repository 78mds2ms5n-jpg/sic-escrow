// MIT License - Read-only JSON-RPC & Multicall3 client for SICEscrow on Base mainnet.
// Zero dependencies, no wallet connect, no keys, no backend.

export const DEFAULT_CONTRACT_ADDRESS =
  "0x6a156bb17046cb941b79ac7691b242163f98a472";

export const MULTICALL3_ADDRESS =
  "0xcA11bde05977b3631167028862bE2a173976CA11";

export const DEFAULT_RPC_URLS = [
  "https://mainnet.base.org",
  "https://base-rpc.publicnode.com",
  "https://1rpc.io/base",
];

export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export const STATUS_NAMES = [
  "None",
  "Open",
  "Assigned",
  "Submitted",
  "Disputed",
  "Accepted",
  "Refunded",
  "Resolved",
  "Cancelled",
];

export const TERMINAL_STATUSES = new Set([
  "Accepted",
  "Refunded",
  "Resolved",
  "Cancelled",
]);

// Verified Keccak-256 4-byte selectors matching src/SICEscrow.sol & Multicall3
export const SELECTORS = {
  VERSION: "0xffa1ad74",
  nextTaskId: "0xfdc3d8d7",
  getTask: "0x1d65e77e",
  totalEscrowed: "0xf9168231",
  feeBps: "0x24a9d853",
  paused: "0x5c975abb",
  aggregate3: "0x82ad56cb",
};

function strip0x(hex) {
  if (typeof hex !== "string") return "";
  return hex.startsWith("0x") || hex.startsWith("0X") ? hex.slice(2) : hex;
}

export function padUint256(value) {
  const n = BigInt(value);
  if (n < 0n) throw new Error("uint256 cannot be negative");
  return n.toString(16).padStart(64, "0");
}

export function padAddress(addr) {
  const clean = strip0x(addr).toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(clean)) {
    throw new Error(`Invalid address: ${addr}`);
  }
  return clean.padStart(64, "0");
}

export function encodeGetTaskCall(taskId) {
  return SELECTORS.getTask + padUint256(taskId);
}

/**
 * ABI-encodes Multicall3.aggregate3(Call3[] calls) where Call3 is (address target, bool allowFailure, bytes callData).
 */
export function encodeAggregate3(calls) {
  const parts = [];
  // Offset to dynamic array (always 0x20)
  parts.push(padUint256(32));
  // Array length
  parts.push(padUint256(calls.length));

  // Pre-encode each Call3 tuple
  const encodedTuples = calls.map((call) => {
    const dataHex = strip0x(call.callData);
    const dataBytesLen = dataHex.length / 2;
    const paddedData = dataHex.padEnd(Math.ceil(dataBytesLen / 32) * 64, "0");
    return (
      padAddress(call.target) +
      padUint256(call.allowFailure ? 1 : 0) +
      padUint256(96) + // offset to bytes within tuple (3 words)
      padUint256(dataBytesLen) +
      paddedData
    );
  });

  // Offsets to each tuple relative to start of array elements
  let runningOffsetBytes = calls.length * 32;
  for (const tupleHex of encodedTuples) {
    parts.push(padUint256(runningOffsetBytes));
    runningOffsetBytes += tupleHex.length / 2;
  }
  for (const tupleHex of encodedTuples) {
    parts.push(tupleHex);
  }
  return SELECTORS.aggregate3 + parts.join("");
}

/**
 * ABI-decodes Multicall3.aggregate3 return value: Result[] where Result is (bool success, bytes returnData).
 */
export function decodeAggregate3(hexResult) {
  const hex = strip0x(hexResult);
  if (hex.length < 128) throw new Error("Multicall3 response too short");
  const arrayOffsetBytes = Number(BigInt("0x" + hex.slice(0, 64)));
  const baseChar = arrayOffsetBytes * 2;
  const count = Number(BigInt("0x" + hex.slice(baseChar, baseChar + 64)));
  const elemsBaseChar = baseChar + 64;

  const results = [];
  for (let i = 0; i < count; i++) {
    const relOffsetBytes = Number(
      BigInt("0x" + hex.slice(elemsBaseChar + i * 64, elemsBaseChar + (i + 1) * 64)),
    );
    const tupleChar = elemsBaseChar + relOffsetBytes * 2;
    const success = BigInt("0x" + hex.slice(tupleChar, tupleChar + 64)) !== 0n;
    const bytesRelOffset = Number(
      BigInt("0x" + hex.slice(tupleChar + 64, tupleChar + 128)),
    );
    const bytesChar = tupleChar + bytesRelOffset * 2;
    const byteLen = Number(BigInt("0x" + hex.slice(bytesChar, bytesChar + 64)));
    const dataHex = hex.slice(bytesChar + 64, bytesChar + 64 + byteLen * 2);
    results.push({ success, returnData: "0x" + dataHex });
  }
  return results;
}

export function decodeUint256(hexResult) {
  const hex = strip0x(hexResult);
  if (hex.length < 64) throw new Error("Invalid uint256 response");
  return BigInt("0x" + hex.slice(0, 64));
}

export function decodeBool(hexResult) {
  return decodeUint256(hexResult) !== 0n;
}

export function decodeString(hexResult) {
  const hex = strip0x(hexResult);
  if (hex.length < 128) throw new Error("Invalid string response");
  const offsetBytes = Number(BigInt("0x" + hex.slice(0, 64)));
  const lenChar = offsetBytes * 2;
  const byteLen = Number(BigInt("0x" + hex.slice(lenChar, lenChar + 64)));
  const strHex = hex.slice(lenChar + 64, lenChar + 64 + byteLen * 2);
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = parseInt(strHex.slice(i * 2, i * 2 + 2), 16);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Decodes SICEscrow.Task tuple (11 fixed 32-byte words).
 */
export function decodeTask(taskId, hexResult) {
  const hex = strip0x(hexResult);
  if (hex.length < 11 * 64) {
    throw new Error(`Invalid Task tuple length for task #${taskId}`);
  }
  const word = (i) => hex.slice(i * 64, (i + 1) * 64);
  const statusBig = BigInt("0x" + word(7));
  const statusCode = statusBig <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(statusBig) : -1;
  const status =
    statusBig >= 0n && statusBig < BigInt(STATUS_NAMES.length)
      ? STATUS_NAMES[Number(statusBig)]
      : `Unknown(${statusBig.toString()})`;
  const poster = "0x" + word(0).slice(24).toLowerCase();
  const worker = "0x" + word(1).slice(24).toLowerCase();
  const amountRaw = BigInt("0x" + word(2));
  const deadline = Number(BigInt("0x" + word(3)));
  const postedAt = Number(BigInt("0x" + word(4)));
  const submittedAt = Number(BigInt("0x" + word(5)));
  const feeBpsSnapshot = Number(BigInt("0x" + word(6)));

  return {
    id: Number(taskId),
    poster,
    worker: worker === ZERO_ADDRESS ? null : worker,
    amountRaw,
    amountUsdc: formatUsdc(amountRaw),
    deadline,
    postedAt,
    submittedAt: submittedAt > 0 ? submittedAt : null,
    feeBpsSnapshot,
    statusCode,
    status,
    isTerminal: TERMINAL_STATUSES.has(status),
    specHash: "0x" + word(8).toLowerCase(),
    resultHash: "0x" + word(9).toLowerCase(),
    disputeReasonHash: "0x" + word(10).toLowerCase(),
  };
}

export function formatUsdc(rawAmount) {
  const amount = BigInt(rawAmount);
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0");
  // Show at least 2 decimals, trim trailing zeros beyond 2 decimals
  const trimmedFrac = frac.replace(/0+$/, "");
  const displayFrac = trimmedFrac.length <= 2 ? frac.slice(0, 2) : trimmedFrac;
  return `${negative ? "-" : ""}${whole.toString()}.${displayFrac}`;
}

export function formatUtc(unixSeconds) {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return "—";
  const d = new Date(unixSeconds * 1000);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toISOString().replace("T", " ").replace(".000Z", " UTC");
}

export function formatRelativeTime(unixSeconds, nowMs = Date.now()) {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return "—";
  const diffSec = Math.round(unixSeconds - nowMs / 1000);
  const abs = Math.abs(diffSec);
  const suffix = diffSec >= 0 ? "left" : "ago";
  const prefix = diffSec >= 0 ? "in " : "";

  if (abs < 60) return diffSec >= 0 ? `in ${abs}s` : `${abs}s ago`;
  const mins = Math.floor(abs / 60);
  if (mins < 60) return diffSec >= 0 ? `in ${mins}m` : `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    const label = remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
    return diffSec >= 0 ? `in ${label}` : `${label} ago`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  const label = remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  return diffSec >= 0 ? `in ${label}` : `${label} ago`;
}

export function shortHex(hex, left = 6, right = 4) {
  if (!hex || hex.length <= left + right + 2) return hex || "—";
  return `${hex.slice(0, left)}…${hex.slice(-right)}`;
}

export function basescanAddressUrl(address) {
  return `https://basescan.org/address/${address}`;
}

export function basescanBlockUrl(blockNumber) {
  return `https://basescan.org/block/${blockNumber}`;
}

export function basescanContractEventsUrl(contractAddress = DEFAULT_CONTRACT_ADDRESS) {
  return `https://basescan.org/address/${contractAddress}#events`;
}

function isRetryableStatus(status) {
  return status === 429 || status === 408 || status >= 500;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function rpcPost(rpcUrl, payload, { fetchImpl = globalThis.fetch, timeoutMs = 12000, maxRetries = 2 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        const err = new Error(`RPC HTTP ${res.status} from ${rpcUrl}`);
        err.status = res.status;
        if (isRetryableStatus(res.status) && attempt < maxRetries) {
          lastError = err;
          await delay(300 * 2 ** attempt);
          continue;
        }
        throw err;
      }
      const json = await res.json();
      if (!Array.isArray(payload) && json?.error) {
        const msg = json.error.message || "RPC error";
        const err = new Error(`RPC error (${json.error.code ?? "?"}): ${msg}`);
        if (/rate|limit|429|timeout/i.test(msg) && attempt < maxRetries) {
          lastError = err;
          await delay(300 * 2 ** attempt);
          continue;
        }
        throw err;
      }
      return json;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries) {
        await delay(300 * 2 ** attempt);
        continue;
      }
      throw lastError;
    }
  }
  throw lastError;
}

async function executeMulticallOrBatch(rpcUrl, calls, opts, blockTag = "latest") {
  // Prefer single Multicall3 eth_call (1 HTTP request, zero batch restrictions)
  try {
    const calldata = encodeAggregate3(
      calls.map((c) => ({ target: c.to, allowFailure: true, callData: c.data })),
    );
    const resp = await rpcPost(
      rpcUrl,
      {
        jsonrpc: "2.0",
        id: 1,
        method: "eth_call",
        params: [{ to: MULTICALL3_ADDRESS, data: calldata }, blockTag],
      },
      opts,
    );
    if (resp?.result && resp.result !== "0x") {
      return {
        mode: "multicall3",
        results: decodeAggregate3(resp.result),
      };
    }
  } catch {
    // Fall back to JSON-RPC batch below
  }

  // Fallback: JSON-RPC batch eth_call
  const batchPayload = calls.map((c, idx) => ({
    jsonrpc: "2.0",
    id: idx + 1,
    method: "eth_call",
    params: [{ to: c.to, data: c.data }, blockTag],
  }));
  const batchResp = await rpcPost(rpcUrl, batchPayload, opts);
  if (!Array.isArray(batchResp)) {
    throw new Error("RPC did not return a JSON-RPC batch array");
  }
  const byId = new Map(batchResp.map((r) => [r.id, r]));
  return {
    mode: "jsonrpc-batch",
    results: calls.map((_, idx) => {
      const r = byId.get(idx + 1);
      const ok = Boolean(r && !r.error && typeof r.result === "string" && r.result !== "0x");
      return { success: ok, returnData: ok ? r.result : "0x" };
    }),
  };
}

/**
 * Loads contract metadata and all tasks (1..nextTaskId-1) pinned to one Base mainnet block with automatic RPC failover.
 */
export async function loadBoardData({
  contractAddress = DEFAULT_CONTRACT_ADDRESS,
  rpcUrls = DEFAULT_RPC_URLS,
  fetchImpl = globalThis.fetch,
  timeoutMs = 12000,
  chunkSize = 50,
} = {}) {
  const candidates = rpcUrls.filter((u) => typeof u === "string" && u.trim().length > 0);
  if (candidates.length === 0) {
    throw new Error("At least one RPC URL is required");
  }

  const errors = [];
  for (const rpcUrl of candidates) {
    try {
      const opts = { fetchImpl, timeoutMs };
      // Pin snapshot to a single block so metadata and paginated task reads are consistent
      let blockNumber = null;
      let blockTag = "latest";
      try {
        const blkResp = await rpcPost(
          rpcUrl,
          { jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] },
          opts,
        );
        if (typeof blkResp?.result === "string" && /^0x[0-9a-f]+$/i.test(blkResp.result)) {
          blockNumber = Number(BigInt(blkResp.result));
          blockTag = blkResp.result;
        }
      } catch {
        // Proceed with "latest" if a custom endpoint restricts eth_blockNumber
      }

      // 1st RPC round-trip: contract metadata (VERSION, nextTaskId, totalEscrowed, feeBps, paused)
      const metaCalls = [
        { to: contractAddress, data: SELECTORS.VERSION },
        { to: contractAddress, data: SELECTORS.nextTaskId },
        { to: contractAddress, data: SELECTORS.totalEscrowed },
        { to: contractAddress, data: SELECTORS.feeBps },
        { to: contractAddress, data: SELECTORS.paused },
      ];
      const metaRes = await executeMulticallOrBatch(rpcUrl, metaCalls, opts, blockTag);
      const [verR, nextR, tvlR, feeR, pausedR] = metaRes.results;
      if (!nextR?.success) {
        throw new Error("Contract did not return nextTaskId()");
      }

      const version = verR?.success ? decodeString(verR.returnData) : "SICEscrow-0.3.0";
      const nextTaskId = Number(decodeUint256(nextR.returnData));
      const totalEscrowedRaw = tvlR?.success ? decodeUint256(tvlR.returnData) : 0n;
      const feeBps = feeR?.success ? Number(decodeUint256(feeR.returnData)) : 50;
      const paused = pausedR?.success ? decodeBool(pausedR.returnData) : false;

      // 2nd RPC round-trip(s): fetch tasks 1..(nextTaskId - 1) in chunks at the same pinned block
      const tasks = [];
      const totalTasks = Math.max(0, nextTaskId - 1);
      for (let start = 1; start <= totalTasks; start += chunkSize) {
        const end = Math.min(totalTasks, start + chunkSize - 1);
        const taskCalls = [];
        for (let id = start; id <= end; id++) {
          taskCalls.push({ to: contractAddress, data: encodeGetTaskCall(id) });
        }
        const taskRes = await executeMulticallOrBatch(rpcUrl, taskCalls, opts, blockTag);
        taskRes.results.forEach((res, idx) => {
          const taskId = start + idx;
          if (res.success && strip0x(res.returnData).length >= 11 * 64) {
            tasks.push(decodeTask(taskId, res.returnData));
          }
        });
      }

      return {
        contractAddress,
        rpcUrl,
        batchMode: metaRes.mode,
        blockNumber,
        fetchedAt: Date.now(),
        version,
        nextTaskId,
        totalEscrowedRaw,
        totalEscrowedUsdc: formatUsdc(totalEscrowedRaw),
        feeBps,
        paused,
        tasks,
      };
    } catch (err) {
      errors.push(`${rpcUrl}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`All RPC endpoints failed:\n${errors.join("\n")}`);
}
