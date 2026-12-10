/* =========================================================
   核心教學參數（上下分區批次結合模型，每輪 1.0 秒）
   ========================================================= */
const CONFIG = {
  minPointsToUnlock: 4,     // 收集至少 4 點即可解鎖完整參考曲線
  batchDuration: 1.0,       // 每一輪結合催化的固定時間（秒）

  // 實驗一（酶濃度）：固定 12 個受質在上方，調整下方酶分子數目
  exp1: {
    fixedSubstrates: 12,
    levels: [0, 3, 6, 9, 12, 24, 36],
    xMax: 36,
    yMax: 18
  },

  // 實驗二（受質濃度）：固定 12 個酶在下方，調整上方初始受質數目
  exp2: {
    fixedEnzymes: 12,
    levels: [0, 3, 6, 9, 12, 24, 36],
    xMax: 36,
    yMax: 15
  },

  colors: {
    enzymeBody: "#0d9488",
    enzymeStroke: "#0f766e",
    progressTrack: "rgba(15, 23, 42, 0.14)",
    progressRing: "#f59e0b",
    substrateFill: "#f59e0b",
    substrateStroke: "#b45309",
    curveMain: "#0284c7",
    curveExcessRef: "#64748b",
    curveSub: "#0d9488"
  }
};

/* =========================================================
   應用程式與演示狀態
   ========================================================= */
const state = {
  activeTab: "exp1",     // "exp1" | "exp2"
  isPaused: false,
  isSlowMo: false,
  lastFrameTime: 0,

  exp1: {
    conc: 0,             // 下方酶分子數目
    points: [],          // [{ x, y }]
    showTheory: false
  },

  exp2: {
    conc: 0,             // 上方初始受質數目
    points: [],          // [{ x, y }]
    showTheory: false
  }
};

const demo = {
  phase: "ready",        // "ready" | "running" | "finished" | "recorded"
  totalEnzymes: 0,
  totalSubstrates: 0,
  expectedRate: 0,       // 初始反應速率：第 1 秒反應的受質數目（個/秒）
  totalBatches: 0,
  currentBatch: 0,
  batchElapsed: 0,       // 當前輪次已進行時間（0 -> 1.0 秒）
  completedCount: 0,     // 累積已反應受質總數
  batchActiveCount: 0,   // 本輪正在結合反應的受質數目
  ripples: []            // { x, y, age, maxAge }
};

/* =========================================================
   DOM 元素參照
   ========================================================= */
const dom = {
  tabExp1: document.getElementById("tab-exp1"),
  tabExp2: document.getElementById("tab-exp2"),
  limitingBadge: document.getElementById("limiting-badge"),
  limitingText: document.getElementById("limiting-text"),
  occupancyText: document.getElementById("occupancy-text"),

  timerDisplay: document.getElementById("timer-display"),
  progressLabel: document.getElementById("progress-label"),
  progressCount: document.getElementById("progress-count"),
  progressFill: document.getElementById("progress-fill"),

  microCanvas: document.getElementById("micro-canvas"),
  graphCanvas: document.getElementById("graph-canvas"),

  btnSlow: document.getElementById("btn-slow"),
  btnPause: document.getElementById("btn-pause"),

  experimentConditionNote: document.getElementById("experiment-condition-note"),
  presetLabel: document.getElementById("preset-label"),
  moleculeSummary: document.getElementById("molecule-summary"),
  presetButtons: document.getElementById("preset-buttons"),

  btnStart: document.getElementById("btn-start"),
  btnRerun: document.getElementById("btn-rerun"),

  pointCounter: document.getElementById("point-counter"),
  calcCard: document.getElementById("calc-card"),
  calcPrompt: document.getElementById("calc-prompt"),
  zeroActionRow: document.getElementById("zero-action-row"),
  btnRecordZero: document.getElementById("btn-record-zero"),
  rateInputRow: document.getElementById("rate-input-row"),
  rateInput: document.getElementById("rate-input"),
  btnSubmitRate: document.getElementById("btn-submit-rate"),
  calcFeedback: document.getElementById("calc-feedback"),

  btnTheory: document.getElementById("btn-theory"),
  btnReset: document.getElementById("btn-reset"),

  explanationTitle: document.getElementById("explanation-title"),
  explanationText: document.getElementById("explanation-text")
};

/* =========================================================
   工具與實驗參數計算
   ========================================================= */
function normalizeNumberInput(str) {
  return str
    .trim()
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[．。]/g, ".");
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function getExperimentSetup() {
  if (state.activeTab === "exp1") {
    const E = state.exp1.conc;
    const S = CONFIG.exp1.fixedSubstrates;
    const rate = Math.min(E, S);
    const batches = E > 0 ? Math.ceil(S / E) : 0;
    return { E, S, rate, batches };
  } else {
    const E = CONFIG.exp2.fixedEnzymes;
    const S = state.exp2.conc;
    const rate = Math.min(E, S);
    const batches = S > 0 ? Math.ceil(S / E) : 0;
    return { E, S, rate, batches };
  }
}

function resetDemo() {
  const { E, S, rate, batches } = getExperimentSetup();

  demo.phase = "ready";
  demo.totalEnzymes = E;
  demo.totalSubstrates = S;
  demo.expectedRate = rate;
  demo.totalBatches = batches;
  demo.currentBatch = 0;
  demo.batchElapsed = 0;
  demo.completedCount = 0;
  demo.batchActiveCount = 0;
  demo.ripples = [];
  state.isPaused = false;

  dom.rateInput.value = "";
  setFeedback("");
  updateUI();
}

/* =========================================================
   批次結合演示步進（每 1.0 秒完成一輪）
   ========================================================= */
function getCurrentBatchCount() {
  if (demo.phase !== "running") return 0;
  const remaining = demo.totalSubstrates - demo.completedCount;
  return Math.max(0, Math.min(demo.totalEnzymes, remaining));
}

function stepDemo(dt) {
  for (let i = demo.ripples.length - 1; i >= 0; i--) {
    demo.ripples[i].age += dt;
    if (demo.ripples[i].age >= demo.ripples[i].maxAge) {
      demo.ripples.splice(i, 1);
    }
  }

  if (demo.phase !== "running") return;

  demo.batchElapsed += dt;
  demo.batchActiveCount = getCurrentBatchCount();

  if (demo.batchElapsed >= CONFIG.batchDuration) {
    const finishedInBatch = demo.batchActiveCount;
    const rect = dom.microCanvas.parentElement.getBoundingClientRect();
    const enzymeSlots = computeEnzymeSlots(rect.width || 560, rect.height || 280, demo.totalEnzymes);
    for (let j = 0; j < finishedInBatch; j++) {
      if (enzymeSlots[j]) {
        demo.ripples.push({
          x: enzymeSlots[j].x,
          y: enzymeSlots[j].y,
          age: 0,
          maxAge: 0.45
        });
      }
    }

    demo.completedCount += finishedInBatch;
    demo.currentBatch++;

    if (demo.completedCount >= demo.totalSubstrates) {
      demo.batchElapsed = CONFIG.batchDuration;
      demo.batchActiveCount = 0;
      demo.phase = "finished";
      dom.rateInput.value = "";
      setFeedback("");
      updateUI();
    } else {
      demo.batchElapsed = 0;
      demo.batchActiveCount = getCurrentBatchCount();
    }
  }
}

/* =========================================================
   教學解說與限制因素判斷
   ========================================================= */
function getPedagogicalInfo() {
  if (state.activeTab === "exp1") {
    const E = state.exp1.conc;
    const S = CONFIG.exp1.fixedSubstrates;

    if (E === 0) {
      return {
        limitingText: "缺乏酶（反應無法進行）",
        badgeClass: "badge-neutral",
        expTitle: "下方沒有酶分子",
        expDesc: "目前沒有活性部位可供上方受質結合，每秒反應數為 0。可先記錄原點 (0, 0)，再點選其他酶分子數目。"
      };
    }
    if (E < S) {
      const extraNote =
        S % E !== 0
          ? `（第 1 秒有 ${E} 個受質同時結合反應，第 2 秒只餘下最後 ${S % E} 個受質完成反應；量度速率以第 1 秒的初始反應速率為準。）`
          : "";
      return {
        limitingText: "酶的濃度（此時受質過剩）",
        badgeClass: "badge-enzyme",
        expTitle: `受質過剩（下方 ${E} 個酶 vs 上方 ${S} 個受質）：初始速率為 ${E} 個/秒`,
        expDesc: `開始時上方受質多於酶，第 1 秒內下方 ${E} 個酶的活性部位全部滿載運作，速率隨酶的數目增加而直線上升。${extraNote}`
      };
    }
    if (E === S) {
      return {
        limitingText: "臨界點（受質剛好全數結合）",
        badgeClass: "badge-critical",
        expTitle: `酶與受質數目相等（${E} 個酶 vs ${S} 個受質）：每秒反應 ${S} 個受質`,
        expDesc: "上方 12 個受質剛好在一輪（1 秒）內全數落入下方 12 個酶的活性部位。試試看點選 24 或 36 個酶會發生甚麼變化。"
      };
    }
    return {
      limitingText: "受質的濃度（受質數目有限）",
      badgeClass: "badge-substrate",
      expTitle: `受質數目有限（下方 ${E} 個酶 vs 上方 ${S} 個受質）：速率停在 ${S} 個/秒`,
      expDesc: `上方總共只有 12 個受質，全部下落結合後，下方仍有 ${E - S} 個實心酶的活性部位空置。因此每秒反應數無法再增加，曲線進入水平平台期。`
    };
  } else {
    const E = CONFIG.exp2.fixedEnzymes;
    const S = state.exp2.conc;

    if (S === 0) {
      return {
        limitingText: "缺乏受質（反應無法進行）",
        badgeClass: "badge-neutral",
        expTitle: "上方沒有受質分子",
        expDesc: "下方 12 個實心酶的活性部位全部空置，每秒反應數為 0。"
      };
    }
    if (S < E) {
      return {
        limitingText: "受質的濃度（此時酶的數量過剩）",
        badgeClass: "badge-substrate",
        expTitle: `酶的數量過剩（上方 ${S} 個受質 vs 下方 ${E} 個酶）：部分活性部位未被佔用`,
        expDesc: `上方只有 ${S} 個受質下落結合，下方明顯有 ${E - S} 個實心酶的活性部位空置。增加受質濃度可佔用更多活性部位，令每秒反應數上升。`
      };
    }
    if (S === E) {
      return {
        limitingText: "臨界點（所有活性部位剛好被佔用）",
        badgeClass: "badge-critical",
        expTitle: `所有 12 個酶的活性部位都被佔用：達最高反應速率（${E} 個/秒）`,
        expDesc: "下方 12 個酶的活性部位全部滿載。若繼續將受質增至 24 或 36 個，觀察多出來的受質會停留在哪裡。"
      };
    }
    return {
      limitingText: "酶的濃度（所有活性部位已被佔用）",
      badgeClass: "badge-enzyme",
      expTitle: `已達最高反應速率（${E} 個/秒）：多餘受質只能排隊等候`,
      expDesc: `下方 12 個酶的活性部位已全部滿載並亮起進度環，上方多出來的 ${S - E} 個受質只能排隊等候下一輪，因此每秒反應速率停在 ${E} 個/秒。`
    };
  }
}

/* =========================================================
   介面更新與預設濃度按鈕渲染
   ========================================================= */
function getActivePointsArray() {
  return state.activeTab === "exp1" ? state.exp1.points : state.exp2.points;
}

function setFeedback(msg, isError = false) {
  dom.calcFeedback.textContent = msg;
  dom.calcFeedback.classList.toggle("feedback-error", isError);
}

function renderPresetButtons() {
  const isExp1 = state.activeTab === "exp1";
  const levels = isExp1 ? CONFIG.exp1.levels : CONFIG.exp2.levels;
  const currentConc = isExp1 ? state.exp1.conc : state.exp2.conc;
  const points = getActivePointsArray();

  dom.presetButtons.innerHTML = "";
  levels.forEach((val) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-btn";
    if (val === currentConc) btn.classList.add("active");
    if (points.some((p) => p.x === val)) btn.classList.add("completed");
    btn.textContent = String(val);
    btn.addEventListener("click", () => {
      if (isExp1) state.exp1.conc = val;
      else state.exp2.conc = val;
      resetDemo();
    });
    dom.presetButtons.appendChild(btn);
  });
}

function updateLiveHUD() {
  const isBoundPhase =
    demo.phase === "running" &&
    demo.batchElapsed >= 0.15 &&
    demo.batchElapsed <= 0.96;
  const occupied = isBoundPhase ? demo.batchActiveCount : 0;

  dom.occupancyText.textContent = `${occupied} / ${demo.totalEnzymes}`;

  const totalElapsed =
    demo.phase === "ready"
      ? 0
      : demo.phase === "running"
        ? demo.currentBatch * CONFIG.batchDuration + demo.batchElapsed
        : demo.totalBatches * CONFIG.batchDuration;
  dom.timerDisplay.textContent = totalElapsed.toFixed(1);

  dom.progressCount.textContent = `${demo.completedCount} / ${demo.totalSubstrates} 個`;
  const pct =
    demo.totalSubstrates > 0
      ? (demo.completedCount / demo.totalSubstrates) * 100
      : 0;
  dom.progressFill.style.width = `${pct}%`;
}

function updateUI() {
  const isExp1 = state.activeTab === "exp1";
  const currentConc = isExp1 ? state.exp1.conc : state.exp2.conc;
  const { E, S } = getExperimentSetup();
  const info = getPedagogicalInfo();

  dom.tabExp1.classList.toggle("active", isExp1);
  dom.tabExp1.setAttribute("aria-selected", String(isExp1));
  dom.tabExp2.classList.toggle("active", !isExp1);
  dom.tabExp2.setAttribute("aria-selected", String(!isExp1));

  if (isExp1) {
    dom.experimentConditionNote.innerHTML =
      "固定條件：<strong>受質數目固定為 12 個</strong>（排於上方）；每 <strong>1 秒</strong>為一輪，觀察<strong>第 1 秒（初始速率）</strong>有多少受質結合反應";
    dom.presetLabel.textContent = "選擇下方酶分子數目（個）：";
  } else {
    dom.experimentConditionNote.innerHTML =
      "固定條件：<strong>酶分子數目固定為 12 個</strong>（排於下方）；每 <strong>1 秒</strong>為一輪，觀察有多少受質能同時結合反應";
    dom.presetLabel.textContent = "選擇上方初始受質數目（個）：";
  }

  dom.moleculeSummary.textContent = `上方受質：${S} 個｜下方酶：${E} 個`;
  renderPresetButtons();

  dom.limitingBadge.className = `limiting-badge ${info.badgeClass}`;
  dom.limitingText.textContent = info.limitingText;
  dom.explanationTitle.textContent = info.expTitle;
  dom.explanationText.textContent = info.expDesc;

  dom.btnSlow.classList.toggle("active", state.isSlowMo);
  dom.btnPause.classList.toggle("active", state.isPaused);
  dom.btnPause.textContent = state.isPaused ? "繼續播放" : "暫停觀察";

  if (currentConc === 0) {
    dom.btnStart.disabled = true;
    dom.btnStart.textContent = "數目為 0（無法反應）";
  } else if (demo.phase === "running") {
    dom.btnStart.disabled = true;
    dom.btnStart.textContent = "反應演示中…";
  } else if (demo.phase === "finished" || demo.phase === "recorded") {
    dom.btnStart.disabled = false;
    dom.btnStart.textContent = "↻ 重播此組動畫";
  } else {
    dom.btnStart.disabled = false;
    dom.btnStart.textContent = "▶ 開始反應演示";
  }

  dom.calcCard.classList.remove("ready-to-solve", "solved");
  dom.zeroActionRow.classList.add("hidden");
  dom.rateInputRow.classList.add("hidden");

  const unitWord = isExp1 ? "個酶" : "個受質";

  if (currentConc === 0) {
    const points = getActivePointsArray();
    const hasZero = points.some((p) => p.x === 0);
    if (hasZero) {
      dom.calcCard.classList.add("solved");
      dom.calcPrompt.textContent = "已記錄原點 (0, 0)。請點選其他分子數目繼續探究。";
    } else {
      dom.calcCard.classList.add("ready-to-solve");
      dom.calcPrompt.textContent = "目前數目為 0，無法進行反應（反應速率 = 0 個/秒）。";
      dom.zeroActionRow.classList.remove("hidden");
    }
  } else if (demo.phase === "ready") {
    dom.calcPrompt.textContent = `已就緒（${currentConc} ${unitWord}）。請點擊左側「▶ 開始反應演示」觀察第 1 秒反應多少個受質。`;
  } else if (demo.phase === "running") {
    dom.calcPrompt.textContent = "觀察第 1 秒（1.0 秒內）有多少個受質下落結合並完成反應（可按「暫停觀察」點算）…";
  } else if (demo.phase === "finished") {
    dom.calcCard.classList.add("ready-to-solve");
    dom.calcPrompt.textContent =
      isExp1 && E === 9
        ? "演示完成！請輸入剛才第 1 秒（初始反應速率）反應的受質數目（個/秒）："
        : "演示完成！請輸入剛才每 1 秒反應的受質數目（個/秒）：";
    dom.rateInputRow.classList.remove("hidden");
  } else if (demo.phase === "recorded") {
    dom.calcCard.classList.add("solved");
    dom.calcPrompt.textContent = `已完成「${currentConc} ${unitWord}」的記錄（速率 = ${demo.expectedRate} 個/秒）並繪點！請點選下一組繼續。`;
  }

  const points = getActivePointsArray();
  const count = points.length;
  const minReq = CONFIG.minPointsToUnlock;
  const unlocked = count >= minReq;

  dom.pointCounter.textContent = `已收集：${count} / ${minReq} 點`;
  dom.btnTheory.disabled = !unlocked;

  const showTheory = isExp1 ? state.exp1.showTheory : state.exp2.showTheory;
  dom.btnTheory.classList.toggle("active", showTheory);
  if (!unlocked) {
    dom.btnTheory.textContent = `顯示完整曲線（需收集 ${minReq} 點）`;
  } else {
    dom.btnTheory.textContent = showTheory ? "隱藏完整曲線" : "顯示完整曲線";
  }

  updateLiveHUD();
  drawGraphCanvas();
}

function addVerifiedPoint(x, y) {
  const points = getActivePointsArray();
  const idx = points.findIndex((p) => p.x === x);
  if (idx !== -1) {
    points[idx] = { x, y };
  } else {
    points.push({ x, y });
    points.sort((a, b) => a.x - b.x);
  }
}

function handleRecordZero() {
  addVerifiedPoint(0, 0);
  setFeedback("已將原點 (0, 0) 加入圖表！");
  updateUI();
}

function handleSubmitRate() {
  if (demo.phase !== "finished") return;

  const clean = normalizeNumberInput(dom.rateInput.value);
  if (!/^\d+(\.\d+)?$/.test(clean)) {
    setFeedback("請輸入整數（例如 3、6、9、12）。", true);
    return;
  }

  const userVal = Number(clean);
  const expected = demo.expectedRate;

  if (Math.abs(userVal - expected) < 1e-9) {
    const x = state.activeTab === "exp1" ? state.exp1.conc : state.exp2.conc;
    addVerifiedPoint(x, expected);
    demo.phase = "recorded";

    const pts = getActivePointsArray();
    if (pts.length === CONFIG.minPointsToUnlock) {
      setFeedback(`答對了！反應速率 = ${expected} 個/秒，已繪點並解鎖「顯示完整曲線」。`);
    } else {
      setFeedback(`答對了！反應速率 = ${expected} 個/秒，數據點已繪製於圖表中。`);
    }
    updateUI();
    return;
  }

  if (state.activeTab === "exp1") {
    const E = state.exp1.conc;
    const S = CONFIG.exp1.fixedSubstrates;
    if (E > S && userVal === E) {
      setFeedback(
        `下方雖然有 ${E} 個酶，但上方只有 ${S} 個受質，因此每 1 秒最多只能反應 ${S} 個受質！`,
        true
      );
      return;
    }
    if (E === 9 && (userVal === 3 || userVal === 6)) {
      setFeedback(
        "留意第 1 秒有 9 個受質同時結合（第 2 秒只因受質快用完才剩 3 個），請輸入第 1 秒的初始反應速率！",
        true
      );
      return;
    }
    setFeedback(
      "再數一次：可按「↻ 重播此組動畫」並使用「慢動作」或「暫停觀察」，點算第 1 秒有幾個受質落入下方結合。",
      true
    );
  } else {
    const E = CONFIG.exp2.fixedEnzymes;
    const S = state.exp2.conc;
    if (S > E && userVal === S) {
      setFeedback(
        `上方雖然有 ${S} 個受質，但下方只有 ${E} 個酶的活性部位，多出來的受質須排隊等候，每 1 秒只能反應 ${E} 個！`,
        true
      );
      return;
    }
    setFeedback(
      "再數一次：下方共有 12 個酶，觀察每 1 秒內有多少個活性部位亮起進度環。",
      true
    );
  }
}

/* =========================================================
   高清 Canvas 尺寸適配
   ========================================================= */
function syncCanvasSize(canvas) {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: rect.width, h: rect.height };
}

function drawRoundedRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/* =========================================================
   左欄繪圖：上受質區、下實心酶區（每行 12 個，支援最多 3 行共 36 個）
   ========================================================= */
function computeSubstrateSlots(w, h, count) {
  const slots = [];
  if (count <= 0) return slots;

  const maxCols = 12;
  const rows = Math.ceil(count / maxCols);
  let topY0 = h * 0.27;
  let rowGap = 0;

  if (rows === 2) {
    topY0 = h * 0.19;
    rowGap = h * 0.16;
  } else if (rows >= 3) {
    topY0 = h * 0.145;
    rowGap = h * 0.115;
  }

  const usableW = w - 50;
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / maxCols);
    const col = i % maxCols;
    const itemsInRow = Math.min(maxCols, count - row * maxCols);
    const stepX = usableW / Math.max(itemsInRow, 1);
    const startX = (w - stepX * (itemsInRow - 1)) / 2;
    slots.push({
      x: startX + col * stepX,
      y: topY0 + row * rowGap
    });
  }
  return slots;
}

function computeEnzymeSlots(w, h, count) {
  const slots = [];
  if (count <= 0) return slots;

  const maxCols = 12;
  const rows = Math.ceil(count / maxCols);
  let botY0 = h * 0.74;
  let rowGap = 0;

  if (rows === 2) {
    botY0 = h * 0.66;
    rowGap = h * 0.18;
  } else if (rows >= 3) {
    botY0 = h * 0.615;
    rowGap = h * 0.13;
  }

  const usableW = w - 50;
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / maxCols);
    const col = i % maxCols;
    const itemsInRow = Math.min(maxCols, count - row * maxCols);
    const stepX = usableW / Math.max(itemsInRow, 1);
    const startX = (w - stepX * (itemsInRow - 1)) / 2;
    slots.push({
      x: startX + col * stepX,
      y: botY0 + row * rowGap
    });
  }
  return slots;
}

function drawUpwardEnzyme(ctx, x, y, r, isWorking, progress) {
  const notchAngle = 0.56;

  if (isWorking) {
    const ringR = r + 3.2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = CONFIG.colors.progressTrack;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, ringR, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.strokeStyle = CONFIG.colors.progressRing;
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-Math.PI / 2);

  ctx.beginPath();
  ctx.arc(0, 0, r, notchAngle, Math.PI * 2 - notchAngle, false);
  ctx.lineTo(1.5, 0);
  ctx.closePath();

  ctx.fillStyle = CONFIG.colors.enzymeBody;
  ctx.strokeStyle = CONFIG.colors.enzymeStroke;
  ctx.lineWidth = 1.6;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawDownwardSubstrate(ctx, tipX, tipY, len, alpha = 1) {
  const halfAngle = 0.48;

  ctx.save();
  ctx.translate(tipX, tipY);
  ctx.rotate(-Math.PI / 2);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, len, -halfAngle, halfAngle, false);
  ctx.closePath();

  ctx.fillStyle = CONFIG.colors.substrateFill;
  ctx.strokeStyle = CONFIG.colors.substrateStroke;
  ctx.lineWidth = 1.3;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawMicroCanvas() {
  const { ctx, w, h } = syncCanvasSize(dom.microCanvas);
  ctx.clearRect(0, 0, w, h);

  // 1. 背景微網格與上下分區分隔線
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 0.8;
  const gridStep = 26;
  ctx.beginPath();
  for (let x = gridStep; x < w; x += gridStep) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = gridStep; y < h; y += gridStep) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  const dividerY = h * 0.48;
  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(16, dividerY);
  ctx.lineTo(w - 16, dividerY);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = "#64748b";
  ctx.font = "600 11.5px system-ui, -apple-system, 'PingFang TC', sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("受質區（待反應）", 12, 16);
  ctx.fillText("酶區（活性部位朝上）", 12, dividerY + 15);
  ctx.restore();

  // 2. 計算整齊排列座標與分子尺寸（3 行時自動縮小確保不重疊）
  const subSlots = computeSubstrateSlots(w, h, demo.totalSubstrates);
  const enzSlots = computeEnzymeSlots(w, h, demo.totalEnzymes);
  const hasThreeEnzRows = demo.totalEnzymes > 24;
  const enzymeR = hasThreeEnzRows
    ? Math.min(11.5, Math.max(8.5, Math.min(w / 44, h / 25)))
    : Math.min(15, Math.max(10.5, w / 39));
  const subLen = enzymeR * 0.88;

  // 3. 完成催化綠色光波
  for (let i = 0; i < demo.ripples.length; i++) {
    const rp = demo.ripples[i];
    const progress = rp.age / rp.maxAge;
    const radius = enzymeR + progress * 12;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(16, 185, 129, ${(1 - progress) * 0.7})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // 4. 本輪動畫進度計算
  const isRunning = demo.phase === "running";
  const t = demo.batchElapsed;
  const activeBatchCount = isRunning ? demo.batchActiveCount : 0;

  let dropFactor = 0;
  let catalysisProgress = 0;
  let fadeAlpha = 1;

  if (isRunning) {
    if (t < 0.22) {
      dropFactor = easeOutCubic(t / 0.22);
    } else if (t < 0.86) {
      dropFactor = 1;
      catalysisProgress = (t - 0.22) / 0.64;
    } else {
      dropFactor = 1;
      catalysisProgress = 1;
      fadeAlpha = Math.max(0, 1 - (t - 0.86) / 0.14);
    }
  }

  // 5. 下方所有實心酶（永遠實心不變）
  for (let j = 0; j < demo.totalEnzymes; j++) {
    const es = enzSlots[j];
    const isWorking = isRunning && j < activeBatchCount && t >= 0.2;
    drawUpwardEnzyme(ctx, es.x, es.y, enzymeR, isWorking, catalysisProgress);
  }

  // 6. 上方待反應與正在結合中的受質
  for (let i = demo.completedCount; i < demo.totalSubstrates; i++) {
    const ss = subSlots[i];
    const batchIndex = i - demo.completedCount;

    if (isRunning && batchIndex < activeBatchCount && enzSlots[batchIndex]) {
      const target = enzSlots[batchIndex];
      const curX = ss.x + (target.x - ss.x) * dropFactor;
      const curY = ss.y + (target.y - 1.5 - ss.y) * dropFactor;
      const curLen = subLen * (0.5 + 0.5 * fadeAlpha);
      drawDownwardSubstrate(ctx, curX, curY, curLen, fadeAlpha);
    } else {
      drawDownwardSubstrate(ctx, ss.x, ss.y + subLen * 0.45, subLen, 1);
    }
  }

  // 7. 底部引導橫幅
  const currentConc = state.activeTab === "exp1" ? state.exp1.conc : state.exp2.conc;
  if (currentConc === 0) {
    drawCanvasBanner(ctx, w, h, "數目為 0，無法進行催化反應");
  } else if (demo.phase === "ready") {
    drawCanvasBanner(ctx, w, h, "已就緒：點擊下方「▶ 開始反應演示」觀察第 1 秒結合數量");
  } else if (demo.phase === "finished") {
    drawCanvasBanner(ctx, w, h, "演示完成！請於右欄輸入第 1 秒反應的受質數目");
  }
}

function drawCanvasBanner(ctx, w, h, text) {
  ctx.save();
  ctx.font = "600 12.5px system-ui, -apple-system, 'PingFang TC', sans-serif";
  const textW = ctx.measureText(text).width;
  const padX = 14;
  const boxW = Math.min(w - 20, textW + padX * 2);
  const boxH = 26;
  const bx = (w - boxW) / 2;
  const by = h - boxH - 6;

  ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
  drawRoundedRectPath(ctx, bx, by, boxW, boxH, 8);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, w / 2, by + boxH / 2);
  ctx.restore();
}

/* =========================================================
   右欄繪圖：座標圖、驗證後的數據點與完整參考線
   ========================================================= */
function drawGraphCanvas() {
  const { ctx, w, h } = syncCanvasSize(dom.graphCanvas);
  const isExp1 = state.activeTab === "exp1";
  const xMax = isExp1 ? CONFIG.exp1.xMax : CONFIG.exp2.xMax;
  const yMax = isExp1 ? CONFIG.exp1.yMax : CONFIG.exp2.yMax;
  const currentConc = isExp1 ? state.exp1.conc : state.exp2.conc;

  const pad = { top: 26, right: 24, bottom: 44, left: 54 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const toX = (val) => pad.left + (val / xMax) * plotW;
  const toY = (val) => pad.top + plotH - (val / yMax) * plotH;

  ctx.clearRect(0, 0, w, h);

  // 1. 輔助格線（每 3 格一條線，讓 3、9 等數據點對齊格線）
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.beginPath();
  const xGridStep = 3;
  for (let x = xGridStep; x <= xMax; x += xGridStep) {
    const px = toX(x);
    ctx.moveTo(px, pad.top);
    ctx.lineTo(px, pad.top + plotH);
  }
  const yStep = 3;
  for (let y = yStep; y <= yMax; y += yStep) {
    const py = toY(y);
    ctx.moveTo(pad.left, py);
    ctx.lineTo(pad.left + plotW, py);
  }
  ctx.stroke();

  // 2. 當前選取濃度垂直虛線
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "rgba(100, 116, 139, 0.48)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(toX(currentConc), pad.top);
  ctx.lineTo(toX(currentConc), pad.top + plotH);
  ctx.stroke();
  ctx.restore();

  // 3. 座標軸與箭頭
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad.left, pad.top + plotH);
  ctx.lineTo(pad.left, pad.top - 8);
  ctx.moveTo(pad.left, pad.top + plotH);
  ctx.lineTo(pad.left + plotW + 8, pad.top + plotH);
  ctx.stroke();

  ctx.fillStyle = "#334155";
  ctx.beginPath();
  ctx.moveTo(pad.left, pad.top - 12);
  ctx.lineTo(pad.left - 4.5, pad.top - 4);
  ctx.lineTo(pad.left + 4.5, pad.top - 4);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(pad.left + plotW + 12, pad.top + plotH);
  ctx.lineTo(pad.left + plotW + 4, pad.top + plotH - 4.5);
  ctx.lineTo(pad.left + plotW + 4, pad.top + plotH + 4.5);
  ctx.closePath();
  ctx.fill();

  // 刻度數字（X 軸每 6 標示保持版面清爽）
  ctx.fillStyle = "#475569";
  ctx.font = "500 11px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  const xLabelStep = 6;
  for (let x = 0; x <= xMax; x += xLabelStep) {
    ctx.fillText(String(x), toX(x), pad.top + plotH + 17);
  }
  ctx.textAlign = "right";
  for (let y = 0; y <= yMax; y += yStep) {
    ctx.fillText(String(y), pad.left - 8, toY(y) + 4);
  }

  // 軸標題
  ctx.fillStyle = "#0f172a";
  ctx.font = "700 12.5px system-ui, -apple-system, 'PingFang TC', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(isExp1 ? "酶分子數目（個）" : "初始受質數目（個）", pad.left + plotW / 2, h - 9);

  ctx.save();
  ctx.translate(15, pad.top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("反應速率（個受質 / 秒）", 0, 0);
  ctx.restore();

  // 4. 完整參考線（收集滿 4 點並開啟時顯示）
  if (isExp1 && state.exp1.showTheory) {
    const S = CONFIG.exp1.fixedSubstrates;

    // 若受質持續過剩的延伸虛線 (0,0) -> (18,18)
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = CONFIG.colors.curveExcessRef;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(toX(0), toY(0));
    ctx.lineTo(toX(yMax), toY(yMax));
    ctx.stroke();
    ctx.restore();

    // 受質數目有限（12個）主折線 (0,0) -> (12,12) -> (36,12)
    ctx.save();
    ctx.strokeStyle = CONFIG.colors.curveMain;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(toX(0), toY(0));
    ctx.lineTo(toX(S), toY(S));
    ctx.lineTo(toX(xMax), toY(S));
    ctx.stroke();

    ctx.font = "700 12px system-ui, -apple-system, 'PingFang TC', sans-serif";
    ctx.fillStyle = CONFIG.colors.curveExcessRef;
    ctx.textAlign = "left";
    ctx.fillText("若受質持續過剩", toX(yMax) + 6, toY(yMax) + 12);

    ctx.fillStyle = CONFIG.colors.curveMain;
    ctx.textAlign = "right";
    ctx.fillText("受質數目有限（12個）", toX(xMax) - 4, toY(S) - 9);
    ctx.restore();
  }

  if (!isExp1 && state.exp2.showTheory) {
    const E = CONFIG.exp2.fixedEnzymes;

    // 最高反應速率水平虛線
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(pad.left, toY(E));
    ctx.lineTo(pad.left + plotW, toY(E));
    ctx.stroke();
    ctx.setLineDash([]);

    // 飽和折線 (0,0) -> (12,12) -> (36,12)
    ctx.strokeStyle = CONFIG.colors.curveSub;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(toX(0), toY(0));
    ctx.lineTo(toX(E), toY(E));
    ctx.lineTo(toX(xMax), toY(E));
    ctx.stroke();

    ctx.font = "700 12px system-ui, -apple-system, 'PingFang TC', sans-serif";
    ctx.fillStyle = "#334155";
    ctx.textAlign = "left";
    ctx.fillText("最高反應速率（12 個/秒）", pad.left + 8, toY(E) - 7);

    ctx.fillStyle = "#0f766e";
    ctx.textAlign = "right";
    ctx.fillText("所有活性部位都被佔用", toX(xMax) - 4, toY(E) + 17);

    ctx.fillStyle = "#b45309";
    ctx.textAlign = "left";
    ctx.fillText("酶過剩（部分活性部位空置）", toX(8), toY(4.5));
    ctx.restore();
  }

  // 5. 學生驗證通過的數據點
  const points = getActivePointsArray();
  const ptColor = isExp1 ? CONFIG.colors.curveMain : CONFIG.colors.curveSub;
  const showTheory = isExp1 ? state.exp1.showTheory : state.exp2.showTheory;

  if (points.length >= 2 && !showTheory) {
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = ptColor;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    ctx.beginPath();
    points.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(toX(p.x), toY(p.y));
      else ctx.lineTo(toX(p.x), toY(p.y));
    });
    ctx.stroke();
    ctx.restore();
  }

  points.forEach((p) => {
    ctx.save();
    ctx.beginPath();
    ctx.arc(toX(p.x), toY(p.y), 5.5, 0, Math.PI * 2);
    ctx.fillStyle = ptColor;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.restore();
  });
}

/* =========================================================
   動畫主迴圈
   ========================================================= */
function animate(timestamp) {
  if (!state.lastFrameTime) state.lastFrameTime = timestamp;
  const rawDt = Math.min(0.05, (timestamp - state.lastFrameTime) / 1000);
  state.lastFrameTime = timestamp;

  if (!state.isPaused) {
    const dt = rawDt * (state.isSlowMo ? 0.4 : 1.0);
    stepDemo(dt);
  }

  drawMicroCanvas();
  updateLiveHUD();
  requestAnimationFrame(animate);
}

/* =========================================================
   事件監聽綁定
   ========================================================= */
dom.tabExp1.addEventListener("click", () => {
  state.activeTab = "exp1";
  resetDemo();
});

dom.tabExp2.addEventListener("click", () => {
  state.activeTab = "exp2";
  resetDemo();
});

dom.btnStart.addEventListener("click", () => {
  const currentConc = state.activeTab === "exp1" ? state.exp1.conc : state.exp2.conc;
  if (currentConc === 0) return;

  if (demo.phase === "finished" || demo.phase === "recorded") {
    resetDemo();
  }
  demo.phase = "running";
  demo.currentBatch = 0;
  demo.batchElapsed = 0;
  demo.completedCount = 0;
  demo.batchActiveCount = getCurrentBatchCount();
  state.isPaused = false;
  setFeedback("");
  updateUI();
});

dom.btnRerun.addEventListener("click", () => {
  resetDemo();
});

dom.btnSlow.addEventListener("click", () => {
  state.isSlowMo = !state.isSlowMo;
  updateUI();
});

dom.btnPause.addEventListener("click", () => {
  if (demo.phase !== "running") return;
  state.isPaused = !state.isPaused;
  updateUI();
});

dom.btnRecordZero.addEventListener("click", handleRecordZero);
dom.btnSubmitRate.addEventListener("click", handleSubmitRate);

dom.rateInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    handleSubmitRate();
  }
});

dom.btnTheory.addEventListener("click", () => {
  if (state.activeTab === "exp1") {
    state.exp1.showTheory = !state.exp1.showTheory;
  } else {
    state.exp2.showTheory = !state.exp2.showTheory;
  }
  updateUI();
});

dom.btnReset.addEventListener("click", () => {
  if (state.activeTab === "exp1") {
    state.exp1.points = [];
    state.exp1.showTheory = false;
    state.exp1.conc = 0;
  } else {
    state.exp2.points = [];
    state.exp2.showTheory = false;
    state.exp2.conc = 0;
  }
  resetDemo();
  setFeedback("已清除目前實驗的全部數據點。");
});

// 監聽 iPad 旋轉與視窗縮放
const resizeObserver = new ResizeObserver(() => {
  drawMicroCanvas();
  drawGraphCanvas();
});
resizeObserver.observe(dom.microCanvas.parentElement);
resizeObserver.observe(dom.graphCanvas.parentElement);

// 初始化啟動
resetDemo();
requestAnimationFrame(animate);