/**
 * 练琴追踪与成长记忆手账（Practice Memory）
 * - 车尔尼 849 全 30 首 + 古典小曲目录与自建曲目
 * - 状态切换、稳态 BPM vs 目标 BPM 提速折线图、小节/页码记忆、指法批注与打卡流水
 */

const STATUS_META = {
  new: { label: "新曲识谱", cls: "status-new" },
  hands_separate: { label: "分手打磨", cls: "status-hs" },
  tempo_building: { label: "提速中", cls: "status-tempo" },
  mastered: { label: "已掌握", cls: "status-mastered" },
};

const CATEGORY_LABEL = {
  czerny849: "车尔尼 849",
  classical_mini: "古典小曲",
  repertoire: "进阶曲目",
};

function renderBpmChartSvg(history, targetBpm) {
  const w = 440;
  const h = 150;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 26;

  if (!history || history.length === 0) {
    return `<div class="empty-chart">尚无 BPM 提速记录，在下方记录一次练习后会自动生成成长折线。</div>`;
  }

  const values = history.map((d) => d.bpm);
  const maxVal = Math.max(targetBpm || 100, ...values) + 8;
  const minVal = Math.max(30, Math.min(...values, targetBpm || 100) - 12);
  const span = Math.max(10, maxVal - minVal);

  const xOf = (i) =>
    history.length === 1
      ? padL + (w - padL - padR) * 0.5
      : padL + (i / (history.length - 1)) * (w - padL - padR);
  const yOf = (v) => padT + (1 - (v - minVal) / span) * (h - padT - padB);

  const pts = history.map((d, i) => `${xOf(i).toFixed(1)},${yOf(d.bpm).toFixed(1)}`).join(" ");
  const targetY = yOf(targetBpm || 100).toFixed(1);

  const dots = history
    .map(
      (d, i) => `
      <circle cx="${xOf(i).toFixed(1)}" cy="${yOf(d.bpm).toFixed(1)}" r="4" class="bpm-dot">
        <title>${d.date}：${d.bpm} BPM（${d.minutes} 分钟）</title>
      </circle>`
    )
    .join("");

  const firstDate = history[0].date.slice(5);
  const lastDate = history[history.length - 1].date.slice(5);

  return `
    <svg viewBox="0 0 ${w} ${h}" class="bpm-svg" role="img" aria-label="BPM 提速成长折线图">
      <line x1="${padL}" y1="${targetY}" x2="${w - padR}" y2="${targetY}" class="bpm-target-line" />
      <text x="${w - padR}" y="${Number(targetY) - 5}" text-anchor="end" class="bpm-axis-label">目标 ${targetBpm} BPM</text>
      <polyline points="${pts}" class="bpm-line" />
      ${dots}
      <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" class="bpm-axis-label">${Math.round(maxVal)}</text>
      <text x="${padL - 6}" y="${h - padB}" text-anchor="end" class="bpm-axis-label">${Math.round(minVal)}</text>
      <text x="${padL}" y="${h - 6}" class="bpm-axis-label">${firstDate}</text>
      <text x="${w - padR}" y="${h - 6}" text-anchor="end" class="bpm-axis-label">${lastDate}</text>
    </svg>
  `;
}

export class MemoryModule {
  constructor({ rootEl, api, onDataChanged, onOpenScore }) {
    this.root = rootEl;
    this.api = api;
    this.onDataChanged = onDataChanged;
    this.onOpenScore = onOpenScore;

    this.pieces = [];
    this.selectedId = null;
    this.selectedLogs = [];
    this.filterCat = "all";
    this.filterStatus = "all";
    this.searchQuery = "";

    this._renderShell();
    this._bindEvents();
  }

  setPieces(pieces) {
    this.pieces = pieces || [];
    if (!this.selectedId && this.pieces.length > 0) {
      // 优先选中最近练过的曲目，否则选 849 No.1
      const practiced = [...this.pieces]
        .filter((p) => p.last_practiced_at)
        .sort((a, b) => b.last_practiced_at.localeCompare(a.last_practiced_at));
      this.selectedId = (practiced[0] || this.pieces[0]).id;
    }
    this._renderList();
    if (this.selectedId) {
      this._loadSelectedPiece(this.selectedId);
    }
  }

  selectPieceById(pieceId) {
    this.selectedId = Number(pieceId);
    this._renderList();
    this._loadSelectedPiece(this.selectedId);
  }

  _renderShell() {
    this.root.innerHTML = `
      <div class="memory-layout">
        <section class="memory-list-pane">
          <div class="section-head">
            <div>
              <h2>练琴记忆手账</h2>
              <p class="section-sub">记住每首 849 与古典小曲的当前速度、停顿小节与指法要点。</p>
            </div>
            <button type="button" class="btn btn-primary" id="mem-add-btn">新增曲目</button>
          </div>

          <div class="filter-bar">
            <div class="segmented-bar segmented-bar--compact" id="mem-cat-tabs">
              <button type="button" class="seg-item is-active" data-cat="all">全部</button>
              <button type="button" class="seg-item" data-cat="czerny849">车尔尼 849</button>
              <button type="button" class="seg-item" data-cat="classical_mini">古典小曲</button>
              <button type="button" class="seg-item" data-cat="active_only">在练中</button>
            </div>
            <input type="search" id="mem-search" class="field-input field-input--search" placeholder="搜索曲名、作曲家或调性..." />
          </div>

          <div class="piece-list" id="mem-piece-list"></div>
        </section>

        <section class="memory-detail-pane" id="mem-detail-pane">
          <div class="empty-hint">从左侧选择一首曲目，查看速度成长与个人批注。</div>
        </section>
      </div>

      <dialog class="studio-dialog" id="mem-add-dialog">
        <form method="dialog" id="mem-add-form" class="dialog-form">
          <div class="dialog-head">
            <h3>新增练习曲目</h3>
            <button type="button" class="icon-close" data-close-dialog aria-label="关闭">×</button>
          </div>
          <div class="form-grid">
            <label class="form-field">
              <span>曲目名称</span>
              <input name="title" class="field-input" required placeholder="例如：小奏鸣曲 Op.36 No.1" />
            </label>
            <label class="form-field">
              <span>作曲家</span>
              <input name="composer" class="field-input" placeholder="例如：M. Clementi" />
            </label>
            <label class="form-field">
              <span>分类</span>
              <select name="category" class="field-input">
                <option value="classical_mini">古典小曲</option>
                <option value="czerny849">车尔尼 849</option>
                <option value="repertoire">进阶曲目</option>
              </select>
            </label>
            <label class="form-field">
              <span>调性</span>
              <input name="key_signature" class="field-input" value="C 大调" />
            </label>
            <label class="form-field">
              <span>当前稳态 BPM</span>
              <input name="current_bpm" type="number" min="0" max="240" class="field-input" value="0" />
            </label>
            <label class="form-field">
              <span>目标 BPM</span>
              <input name="target_bpm" type="number" min="30" max="240" class="field-input" value="104" />
            </label>
            <label class="form-field form-field--full">
              <span>指法与练习要点</span>
              <textarea name="notes" rows="3" class="field-input" placeholder="记录易错小节、指法安排或情绪提示"></textarea>
            </label>
          </div>
          <div class="dialog-actions">
            <button type="button" class="btn btn-subtle" data-close-dialog>取消</button>
            <button type="submit" class="btn btn-primary">保存到手账</button>
          </div>
        </form>
      </dialog>
    `;
  }

  _bindEvents() {
    const catTabs = this.root.querySelector("#mem-cat-tabs");
    catTabs.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cat]");
      if (!btn) return;
      this.filterCat = btn.dataset.cat;
      catTabs.querySelectorAll(".seg-item").forEach((el) => el.classList.toggle("is-active", el === btn));
      this._renderList();
    });

    this.root.querySelector("#mem-search").addEventListener("input", (e) => {
      this.searchQuery = e.target.value.trim().toLowerCase();
      this._renderList();
    });

    const dialog = this.root.querySelector("#mem-add-dialog");
    this.root.querySelector("#mem-add-btn").addEventListener("click", () => dialog.showModal());
    dialog.querySelectorAll("[data-close-dialog]").forEach((btn) =>
      btn.addEventListener("click", () => dialog.close())
    );

    this.root.querySelector("#mem-add-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const res = await this.api.post("/api/pieces", {
        title: fd.get("title"),
        composer: fd.get("composer"),
        category: fd.get("category"),
        key_signature: fd.get("key_signature"),
        current_bpm: Number(fd.get("current_bpm") || 0),
        target_bpm: Number(fd.get("target_bpm") || 100),
        notes: fd.get("notes"),
      });
      if (res.ok) {
        e.target.reset();
        dialog.close();
        this.selectedId = res.id;
        this.setPieces(res.pieces);
        this.onDataChanged?.({ pieces: res.pieces });
      }
    });
  }

  _filteredPieces() {
    return this.pieces.filter((p) => {
      if (this.filterCat === "active_only") {
        if (p.status !== "hands_separate" && p.status !== "tempo_building") return false;
      } else if (this.filterCat !== "all" && p.category !== this.filterCat) {
        return false;
      }
      if (this.searchQuery) {
        const hay = `${p.title} ${p.composer} ${p.key_signature} ${p.notes}`.toLowerCase();
        if (!hay.includes(this.searchQuery)) return false;
      }
      return true;
    });
  }

  _renderList() {
    const listEl = this.root.querySelector("#mem-piece-list");
    const items = this._filteredPieces();
    if (items.length === 0) {
      listEl.innerHTML = `<p class="empty-hint">没有匹配的曲目，可点击右上角「新增曲目」。</p>`;
      return;
    }

    listEl.innerHTML = items
      .map((p) => {
        const st = STATUS_META[p.status] || STATUS_META.new;
        const bpmText = p.current_bpm ? `${p.current_bpm} → ${p.target_bpm} BPM` : `目标 ${p.target_bpm} BPM`;
        const progress = p.target_bpm ? Math.min(100, Math.round((p.current_bpm / p.target_bpm) * 100)) : 0;
        const active = p.id === this.selectedId ? "is-selected" : "";
        return `
          <button type="button" class="piece-row ${active}" data-piece-id="${p.id}">
            <div class="piece-row__top">
              <strong class="piece-row__title">${p.title}</strong>
              <span class="status-text ${st.cls}">${st.label}</span>
            </div>
            <div class="piece-row__meta">
              <span>${p.composer || CATEGORY_LABEL[p.category] || ""} · ${p.key_signature}</span>
              <span class="tabular">${bpmText}</span>
            </div>
            <div class="piece-progress-track">
              <div class="piece-progress-fill" style="width:${progress}%"></div>
            </div>
          </button>
        `;
      })
      .join("");

    listEl.onclick = (e) => {
      const btn = e.target.closest("[data-piece-id]");
      if (!btn) return;
      this.selectPieceById(Number(btn.dataset.pieceId));
    };
  }

  async _loadSelectedPiece(pieceId) {
    const piece = this.pieces.find((p) => p.id === pieceId);
    if (!piece) return;
    const res = await this.api.get(`/api/pieces/${pieceId}/logs`);
    this.selectedLogs = res.ok ? res.logs : [];
    this._renderDetail(piece);
  }

  _renderDetail(p) {
    const pane = this.root.querySelector("#mem-detail-pane");
    const lastDate = p.last_practiced_at ? p.last_practiced_at.slice(0, 10) : "尚未练习";

    pane.innerHTML = `
      <div class="detail-head">
        <div>
          <h3 class="detail-title">${p.title}</h3>
          <p class="detail-sub">${p.composer || "古典练习曲"} · ${p.key_signature} · 累计 <span class="tabular">${p.total_minutes}</span> 分钟 · 最近练习 ${lastDate}</p>
        </div>
        <div class="detail-head-actions">
          ${p.score_id ? `<button type="button" class="btn btn-subtle" id="mem-open-score">打开关联 PDF</button>` : ""}
          <button type="button" class="link-btn link-btn--danger" id="mem-delete-piece">删除</button>
        </div>
      </div>

      <div class="detail-section">
        <span class="field-label">当前状态</span>
        <div class="segmented-bar segmented-bar--compact" id="mem-status-bar">
          ${Object.entries(STATUS_META)
            .map(
              ([k, info]) =>
                `<button type="button" class="seg-item ${p.status === k ? "is-active" : ""}" data-status="${k}">${info.label}</button>`
            )
            .join("")}
        </div>
      </div>

      <div class="detail-section">
        <div class="panel-head">
          <h4>速度成长曲线</h4>
          <span class="tabular detail-bpm-readout">当前 ${p.current_bpm || "—"} / 目标 ${p.target_bpm} BPM</span>
        </div>
        <div class="bpm-chart-wrap">${renderBpmChartSvg(p.bpm_history, p.target_bpm)}</div>
      </div>

      <form class="detail-section log-form" id="mem-log-form">
        <h4>记录一次练习打卡</h4>
        <div class="form-grid form-grid--3">
          <label class="form-field">
            <span>练习时长（分钟）</span>
            <input name="duration_minutes" type="number" min="1" max="240" class="field-input" value="15" required />
          </label>
          <label class="form-field">
            <span>本次稳态 BPM</span>
            <input name="bpm" type="number" min="20" max="240" class="field-input" value="${p.current_bpm || ""}" placeholder="例如 96" />
          </label>
          <label class="form-field">
            <span>停在小节 / 页码</span>
            <input name="stopped_at" class="field-input" value="${p.last_measure || ""}" placeholder="例如：m.17 / P.2" />
          </label>
        </div>
        <div class="log-form__bottom">
          <input name="memo" class="field-input" placeholder="一句话记录本次卡点或手感突破（可选）" />
          <button type="submit" class="btn btn-primary">记入成长手账</button>
        </div>
      </form>

      <div class="detail-section">
        <div class="panel-head">
          <h4>个人指法与易错点批注</h4>
          <button type="button" class="link-btn" id="mem-save-notes">保存批注</button>
        </div>
        <textarea id="mem-notes-input" rows="4" class="field-input" placeholder="记下关键指法、左手跨度、踏板切分或容易抢拍的位置...">${p.notes || ""}</textarea>
        <div class="inline-meta-row">
          <label class="inline-field">
            <span>目标 BPM</span>
            <input id="mem-target-bpm" type="number" min="30" max="240" class="field-input field-input--xs" value="${p.target_bpm}" />
          </label>
          <label class="inline-field">
            <span>上次停在</span>
            <input id="mem-last-measure" class="field-input field-input--sm" value="${p.last_measure || ""}" placeholder="小节 / 页码" />
          </label>
        </div>
      </div>

      <div class="detail-section">
        <h4>历史练习流水</h4>
        <div class="log-history">
          ${
            this.selectedLogs.length === 0
              ? `<p class="empty-hint">暂无打卡记录，练完一小段即可在上方记录。</p>`
              : this.selectedLogs
                  .slice(0, 12)
                  .map(
                    (l) => `
                <div class="log-row">
                  <span class="tabular log-row__date">${l.practiced_on}</span>
                  <span class="tabular log-row__stat">${l.duration_minutes} 分钟${l.bpm ? ` · ${l.bpm} BPM` : ""}${l.stopped_at ? ` · 停在 ${l.stopped_at}` : ""}</span>
                  <span class="log-row__memo">${l.memo || ""}</span>
                </div>`
                  )
                  .join("")
          }
        </div>
      </div>
    `;

    // 状态热切
    pane.querySelector("#mem-status-bar").addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-status]");
      if (!btn) return;
      const res = await this.api.patch(`/api/pieces/${p.id}`, { status: btn.dataset.status });
      if (res.ok) {
        this.pieces = res.pieces;
        this._renderList();
        this._renderDetail(this.pieces.find((x) => x.id === p.id));
        this.onDataChanged?.({ pieces: res.pieces, reminders: res.reminders });
      }
    });

    // 保存批注与目标速度
    const saveMeta = async () => {
      const notes = pane.querySelector("#mem-notes-input").value;
      const target_bpm = Number(pane.querySelector("#mem-target-bpm").value || p.target_bpm);
      const last_measure = pane.querySelector("#mem-last-measure").value.trim();
      const res = await this.api.patch(`/api/pieces/${p.id}`, { notes, target_bpm, last_measure });
      if (res.ok) {
        this.pieces = res.pieces;
        this._renderList();
        this.onDataChanged?.({ pieces: res.pieces, toast: "曲目批注与目标速度已保存" });
      }
    };
    pane.querySelector("#mem-save-notes").addEventListener("click", saveMeta);
    pane.querySelector("#mem-target-bpm").addEventListener("change", saveMeta);
    pane.querySelector("#mem-last-measure").addEventListener("change", saveMeta);

    // 打卡表单提交
    pane.querySelector("#mem-log-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const bpmVal = fd.get("bpm");
      const res = await this.api.post(`/api/pieces/${p.id}/logs`, {
        duration_minutes: Number(fd.get("duration_minutes") || 15),
        bpm: bpmVal ? Number(bpmVal) : null,
        stopped_at: String(fd.get("stopped_at") || "").trim(),
        memo: String(fd.get("memo") || "").trim(),
        // 首次记录 BPM 时自动把「新曲识谱」推进到「分手打磨」或「提速中」
        status: p.status === "new" ? (bpmVal ? "tempo_building" : "hands_separate") : p.status,
      });
      if (res.ok) {
        this.pieces = res.pieces;
        this.selectedLogs = res.logs;
        this._renderList();
        this._renderDetail(this.pieces.find((x) => x.id === p.id));
        this.onDataChanged?.({
          pieces: res.pieces,
          calendar: res.calendar,
          reminders: res.reminders,
          toast: "已记入练琴记忆手账",
        });
      }
    });

    // 打开关联 PDF
    pane.querySelector("#mem-open-score")?.addEventListener("click", () => {
      this.onOpenScore?.(p.score_id);
    });

    // 删除曲目
    pane.querySelector("#mem-delete-piece").addEventListener("click", async () => {
      if (!window.confirm(`确定删除曲目「${p.title}」及其练习流水吗？`)) return;
      const res = await this.api.del(`/api/pieces/${p.id}`);
      if (res.ok) {
        this.selectedId = null;
        this.setPieces(res.pieces);
        this.onDataChanged?.({ pieces: res.pieces, toast: "已删除曲目" });
      }
    });
  }
}
