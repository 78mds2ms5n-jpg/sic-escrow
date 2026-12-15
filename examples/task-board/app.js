import {
  DEFAULT_CONTRACT_ADDRESS,
  DEFAULT_RPC_URLS,
  STATUS_NAMES,
  basescanAddressUrl,
  basescanBlockUrl,
  basescanContractEventsUrl,
  formatRelativeTime,
  formatUtc,
  loadBoardData,
  shortHex,
} from "./sic-rpc.mjs";

const STORAGE_RPC_KEY = "sic_task_board_rpc_url";
const FILTER_OPTIONS = ["All", ...STATUS_NAMES.filter((s) => s !== "None")];

const els = {
  version: document.getElementById("contract-version"),
  pausedBadge: document.getElementById("paused-badge"),
  contractLink: document.getElementById("contract-link"),
  eventsLink: document.getElementById("events-link"),
  rpcForm: document.getElementById("rpc-form"),
  rpcInput: document.getElementById("rpc-input"),
  refreshBtn: document.getElementById("refresh-btn"),
  resetRpcBtn: document.getElementById("reset-rpc-btn"),
  rpcStatus: document.getElementById("rpc-status"),
  errorBanner: document.getElementById("error-banner"),
  errorMessage: document.getElementById("error-message"),
  retryBtn: document.getElementById("retry-btn"),
  statOpen: document.getElementById("stat-open"),
  statInProgress: document.getElementById("stat-in-progress"),
  statCompleted: document.getElementById("stat-completed"),
  statTvl: document.getElementById("stat-tvl"),
  statFee: document.getElementById("stat-fee"),
  filterPills: document.getElementById("filter-pills"),
  searchInput: document.getElementById("search-input"),
  taskList: document.getElementById("task-list"),
};

let boardState = null;
let activeStatus = "All";
let searchQuery = "";
let loading = false;

function getConfiguredRpcs() {
  const custom = els.rpcInput.value.trim();
  if (!custom) return DEFAULT_RPC_URLS;
  return [custom, ...DEFAULT_RPC_URLS.filter((u) => u !== custom)];
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderFilterPills(tasks) {
  const counts = new Map();
  for (const t of tasks) {
    counts.set(t.status, (counts.get(t.status) ?? 0) + 1);
  }
  els.filterPills.innerHTML = FILTER_OPTIONS.map((status) => {
    const count = status === "All" ? tasks.length : (counts.get(status) ?? 0);
    const active = status === activeStatus ? " active" : "";
    const openCls = status === "Open" ? " pill-open" : "";
    return `<button type="button" class="pill${openCls}${active}" role="tab" aria-selected="${status === activeStatus}" data-status="${status}">${status} (${count})</button>`;
  }).join("");
}

function renderTasks() {
  if (!boardState) return;
  const tasks = boardState.tasks;
  renderFilterPills(tasks);

  const q = searchQuery.trim().toLowerCase();
  const filtered = tasks
    .filter((t) => activeStatus === "All" || t.status === activeStatus)
    .filter((t) => {
      if (!q) return true;
      return (
        String(t.id) === q.replace(/^#/, "") ||
        t.poster.includes(q) ||
        (t.worker && t.worker.includes(q)) ||
        t.specHash.includes(q) ||
        t.status.toLowerCase().includes(q)
      );
    })
    // Show Open tasks first, then newest task id first
    .sort((a, b) => {
      if (a.status === "Open" && b.status !== "Open") return -1;
      if (b.status === "Open" && a.status !== "Open") return 1;
      return b.id - a.id;
    });

  if (filtered.length === 0) {
    els.taskList.innerHTML = `<div class="empty-state">No tasks match the current filter.</div>`;
    return;
  }

  const nowMs = Date.now();
  els.taskList.innerHTML = filtered
    .map((task) => {
      const cardClass =
        task.status === "Open"
          ? "task-card is-open"
          : task.isTerminal
            ? "task-card is-terminal"
            : "task-card";
      const amountLabel = task.isTerminal
        ? `${task.amountUsdc} USDC <span class="field-sub">(settled; see BaseScan events)</span>`
        : `${task.amountUsdc} USDC`;
      const workerHtml = task.worker
        ? `<a href="${basescanAddressUrl(task.worker)}" target="_blank" rel="noopener noreferrer">${escapeHtml(shortHex(task.worker, 8, 6))}</a>
           <button type="button" class="btn-copy" data-copy="${escapeHtml(task.worker)}">Copy</button>`
        : `<span class="field-sub">Unassigned</span>`;

      return `
        <article class="${cardClass}">
          <div class="task-top">
            <div class="task-id-group">
              <span class="task-id">Task #${task.id}</span>
              <span class="badge badge-${escapeHtml(task.status)}">${escapeHtml(task.status)}</span>
              <a href="${basescanContractEventsUrl(boardState.contractAddress)}" target="_blank" rel="noopener noreferrer" class="field-sub">
                BaseScan ↗
              </a>
            </div>
            <div class="task-amount${task.isTerminal ? " settled" : ""}">${amountLabel}</div>
          </div>

          <div class="task-fields">
            <div>
              <div class="field-label">Deadline</div>
              <div class="field-value">
                <span>${escapeHtml(formatUtc(task.deadline))}</span>
                <span class="field-sub">(${escapeHtml(formatRelativeTime(task.deadline, nowMs))})</span>
              </div>
            </div>

            <div>
              <div class="field-label">Poster</div>
              <div class="field-value">
                <a href="${basescanAddressUrl(task.poster)}" target="_blank" rel="noopener noreferrer">${escapeHtml(shortHex(task.poster, 8, 6))}</a>
                <button type="button" class="btn-copy" data-copy="${escapeHtml(task.poster)}">Copy</button>
              </div>
            </div>

            <div>
              <div class="field-label">Worker</div>
              <div class="field-value">${workerHtml}</div>
            </div>

            <div>
              <div class="field-label">Spec Hash</div>
              <div class="field-value">
                <span title="${escapeHtml(task.specHash)}">${escapeHtml(shortHex(task.specHash, 10, 8))}</span>
                <button type="button" class="btn-copy" data-copy="${escapeHtml(task.specHash)}">Copy</button>
              </div>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderSummary() {
  if (!boardState) return;
  const tasks = boardState.tasks;
  const openCount = tasks.filter((t) => t.status === "Open").length;
  const inProgressCount = tasks.filter((t) =>
    ["Assigned", "Submitted", "Disputed"].includes(t.status),
  ).length;
  const completedCount = tasks.filter((t) => t.isTerminal).length;

  els.version.textContent = boardState.version;
  els.pausedBadge.classList.toggle("hidden", !boardState.paused);
  els.contractLink.href = basescanAddressUrl(boardState.contractAddress);
  els.contractLink.textContent = boardState.contractAddress;
  els.eventsLink.href = basescanContractEventsUrl(boardState.contractAddress);

  els.statOpen.textContent = String(openCount);
  els.statInProgress.textContent = String(inProgressCount);
  els.statCompleted.textContent = String(completedCount);
  els.statTvl.textContent = `${boardState.totalEscrowedUsdc} USDC`;
  els.statFee.textContent = `${(boardState.feeBps / 100).toFixed(2)}%`;

  const blockPart = boardState.blockNumber
    ? ` at block <a href="${basescanBlockUrl(boardState.blockNumber)}" target="_blank" rel="noopener noreferrer">#${boardState.blockNumber}</a>`
    : "";
  els.rpcStatus.innerHTML = `Synced ${tasks.length} task(s)${blockPart} via ${escapeHtml(boardState.rpcUrl)} (${escapeHtml(boardState.batchMode)}) · ${escapeHtml(formatUtc(Math.floor(boardState.fetchedAt / 1000)))}`;
}

async function refresh() {
  if (loading) return;
  loading = true;
  els.refreshBtn.disabled = true;
  els.errorBanner.classList.add("hidden");
  els.rpcStatus.textContent = "Loading on-chain tasks from Base mainnet…";

  try {
    boardState = await loadBoardData({
      contractAddress: DEFAULT_CONTRACT_ADDRESS,
      rpcUrls: getConfiguredRpcs(),
    });
    renderSummary();
    renderTasks();
  } catch (err) {
    els.errorMessage.textContent =
      err instanceof Error ? err.message : "Failed to query Base mainnet RPC.";
    els.errorBanner.classList.remove("hidden");
    els.rpcStatus.textContent = "RPC error — try another endpoint or retry.";
    if (!boardState) {
      els.taskList.innerHTML = `<div class="empty-state">Unable to load tasks. Check RPC connectivity and click Retry.</div>`;
    }
  } finally {
    loading = false;
    els.refreshBtn.disabled = false;
  }
}

// Event bindings
els.rpcForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const custom = els.rpcInput.value.trim();
  try {
    if (custom) localStorage.setItem(STORAGE_RPC_KEY, custom);
    else localStorage.removeItem(STORAGE_RPC_KEY);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  refresh();
});

els.resetRpcBtn.addEventListener("click", () => {
  els.rpcInput.value = "";
  try {
    localStorage.removeItem(STORAGE_RPC_KEY);
  } catch {
    // Ignore
  }
  refresh();
});

els.retryBtn.addEventListener("click", () => refresh());

els.filterPills.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-status]");
  if (!btn) return;
  activeStatus = btn.dataset.status;
  renderTasks();
});

els.searchInput.addEventListener("input", (e) => {
  searchQuery = e.target.value;
  renderTasks();
});

els.taskList.addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-copy]");
  if (!btn) return;
  const text = btn.dataset.copy;
  try {
    await navigator.clipboard.writeText(text);
    const orig = btn.textContent;
    btn.textContent = "Copied";
    setTimeout(() => {
      btn.textContent = orig;
    }, 1500);
  } catch {
    btn.textContent = "Copy failed";
  }
});

// Restore saved custom RPC if present
try {
  const saved = localStorage.getItem(STORAGE_RPC_KEY);
  if (saved) els.rpcInput.value = saved;
} catch {
  // Ignore
}

refresh();
