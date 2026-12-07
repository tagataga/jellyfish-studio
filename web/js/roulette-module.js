/**
 * 正经钢琴家点歌台 · 钢琴独奏 IMSLP 抽签模块（桌面端 & 手机端共用）
 */

const QUICK_CHIPS = [
  { label: "🎲 全随机", q: "" },
  { label: "拉威尔", q: "拉威尔" },
  { label: "德彪西", q: "德彪西" },
  { label: "肖邦", q: "肖邦" },
  { label: "李斯特", q: "李斯特" },
  { label: "拉赫", q: "拉赫玛尼诺夫" },
  { label: "斯克里亚宾", q: "斯克里亚宾" },
  { label: "梅特纳", q: "梅特纳" },
  { label: "巴赫", q: "巴赫" },
  { label: "斯卡拉蒂", q: "斯卡拉蒂" },
  { label: "勃拉姆斯", q: "勃拉姆斯" },
  { label: "印象派", q: "印象派" },
  { label: "巴洛克", q: "巴洛克" },
  { label: "俄派", q: "俄派" },
  { label: "西班牙", q: "西班牙" },
  { label: "安可小品", q: "安可小品" },
  { label: "夜曲", q: "夜曲" },
];

function escHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class RouletteModule {
  constructor({ rootEl, apiBase = "", compact = false, onPiecesUpdated = null, notify = null }) {
    this.rootEl = rootEl;
    this.apiBase = apiBase.replace(/\/+$/, "");
    this.compact = compact;
    this.onPiecesUpdated = onPiecesUpdated;
    this.notify = notify || ((m) => console.log(m));

    this.currentPiece = null;
    this.matchedHint = "";
    this.poolCount = 0;
    this.history = [];
    this.isDrawing = false;
    this.rendered = false;
  }

  async reqJson(path, opts = {}) {
    const url = `${this.apiBase}${path}`;
    const res = await fetch(url, {
      cache: "no-store",
      credentials: "include",
      ...opts,
    });
    if (res.status === 401) {
      const dlg = document.getElementById("m-pin-dialog");
      if (dlg && typeof dlg.showModal === "function") dlg.showModal();
      throw new Error("请先输入远程访问口令解锁");
    }
    return res.json();
  }

  mount() {
    if (!this.rootEl || this.rendered) return;
    this.rendered = true;
    this.rootEl.innerHTML = `
      <div class="rl-wrap ${this.compact ? "rl-compact" : ""}">
        <div class="rl-card rl-hero">
          <div class="rl-head">
            <div>
              <h2 class="rl-title">🎲 正经钢琴家点歌台</h2>
              <p class="rl-sub">模糊输入作曲家（中/日/英）或流派风格，随机抽一首<strong>纯钢琴独奏</strong>曲目，附真实 IMSLP 乐谱直达与导赏介绍。</p>
            </div>
          </div>

          <div class="rl-search-row">
            <input type="text" class="rl-input" data-rl="query" placeholder="输入作曲家或风格（如 拉威尔 / ショパン / 印象派 / 俄派 / 留空全随机）" />
            <button type="button" class="rl-btn rl-btn-primary" data-rl="draw">🎲 抽一首</button>
          </div>

          <div class="rl-chips" data-rl="chips">
            ${QUICK_CHIPS.map((c) => `<button type="button" class="rl-chip" data-chip-q="${escHtml(c.q)}">${escHtml(c.label)}</button>`).join("")}
          </div>

          <div class="rl-opts">
            <label class="rl-chk">
              <input type="checkbox" data-rl="allowLarge" />
              <span>放开大型作品（奏鸣曲 / 叙事曲 / 组曲）</span>
            </label>
            <label class="rl-chk">
              <input type="checkbox" data-rl="forceLive" />
              <span>从 IMSLP 官方全库实时盲盒现抓</span>
            </label>
          </div>
        </div>

        <div data-rl="resultMount"></div>

        <div class="rl-card rl-history-card">
          <div class="rl-hist-head">
            <h3>点歌记录 & 防重抽清单</h3>
            <span class="rl-muted" data-rl="histCount">0 条</span>
          </div>
          <div class="rl-hist-list" data-rl="histList">
            <div class="rl-empty">暂无点歌记录。抽中喜欢的曲子后，可标记「已点过」防止下次重抽，或一键收藏进练琴手账。</div>
          </div>
        </div>
      </div>
    `;

    this._injectStyles();
    this._bindEvents();
    this.loadHistory();
  }

  _injectStyles() {
    if (document.getElementById("rl-module-style")) return;
    const style = document.createElement("style");
    style.id = "rl-module-style";
    style.textContent = `
      .rl-wrap { max-width: 920px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; padding: 6px 0 28px; }
      .rl-compact { padding: 0 0 18px; gap: 11px; }
      .rl-card { background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.10); border-radius: 14px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
      .rl-compact .rl-card { padding: 13px; border-radius: 12px; gap: 10px; }
      .rl-title { margin: 0; font-size: 18px; font-weight: 700; color: #f3f4f6; }
      .rl-compact .rl-title { font-size: 16px; }
      .rl-sub { margin: 4px 0 0; font-size: 12.5px; color: #9ca3af; line-height: 1.55; }
      .rl-search-row { display: flex; gap: 8px; align-items: stretch; }
      .rl-input { flex: 1; min-width: 0; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: rgba(0,0,0,0.28); color: #f3f4f6; font-size: 14px; font-family: inherit; }
      .rl-input:focus { outline: none; border-color: #d4a373; }
      .rl-btn { border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.06); color: #f3f4f6; padding: 8px 13px; border-radius: 10px; font-size: 13px; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; gap: 5px; font-family: inherit; white-space: nowrap; }
      .rl-btn:hover { border-color: rgba(255,255,255,0.32); }
      .rl-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .rl-btn-primary { background: linear-gradient(135deg, #d4a373, #b5835a); border-color: transparent; color: #16120e; font-weight: 700; }
      .rl-btn-imslp { background: rgba(56,189,248,0.16); border-color: rgba(56,189,248,0.45); color: #7dd3fc; font-weight: 600; }
      .rl-btn-ok { background: rgba(34,197,94,0.16); border-color: rgba(34,197,94,0.45); color: #86efac; }
      .rl-btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 8px; }
      .rl-chips { display: flex; gap: 6px; flex-wrap: wrap; }
      .rl-compact .rl-chips { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 2px; scrollbar-width: none; }
      .rl-compact .rl-chips::-webkit-scrollbar { display: none; }
      .rl-chip { white-space: nowrap; padding: 5px 10px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.04); color: #d1d5db; font-size: 12px; cursor: pointer; font-family: inherit; }
      .rl-chip:hover, .rl-chip.is-active { border-color: #d4a373; color: #fde68a; background: rgba(212,163,115,0.14); }
      .rl-opts { display: flex; gap: 14px; flex-wrap: wrap; font-size: 12.5px; color: #9ca3af; }
      .rl-chk { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; user-select: none; }
      .rl-result { background: linear-gradient(160deg, rgba(212,163,115,0.11), rgba(22,25,34,0.92)); border: 1px solid rgba(212,163,115,0.42); }
      .rl-meta-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .rl-pill { font-size: 11.5px; padding: 2px 9px; border-radius: 999px; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.14); color: #e5e7eb; }
      .rl-pill-gold { background: rgba(212,163,115,0.18); border-color: rgba(212,163,115,0.45); color: #fde68a; }
      .rl-pill-live { background: rgba(56,189,248,0.15); border-color: rgba(56,189,248,0.4); color: #7dd3fc; }
      .rl-piece-zh { font-size: 20px; font-weight: 700; color: #fff; line-height: 1.3; }
      .rl-compact .rl-piece-zh { font-size: 17px; }
      .rl-piece-orig { font-size: 14px; color: #d4a373; font-weight: 600; }
      .rl-composer { font-size: 13.5px; color: #cbd5e1; }
      .rl-intro { margin: 0; font-size: 13.5px; line-height: 1.7; color: #e5e7eb; background: rgba(0,0,0,0.22); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 11px 13px; }
      .rl-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
      .rl-note-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding-top: 6px; border-top: 1px dashed rgba(255,255,255,0.12); }
      .rl-note-input { flex: 1; min-width: 160px; padding: 7px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.12); background: rgba(0,0,0,0.24); color: #f3f4f6; font-size: 12.5px; font-family: inherit; }
      .rl-hist-head { display: flex; justify-content: space-between; align-items: center; }
      .rl-hist-head h3 { margin: 0; font-size: 14.5px; }
      .rl-muted { font-size: 12px; color: #9ca3af; }
      .rl-hist-list { display: flex; flex-direction: column; gap: 8px; }
      .rl-hist-item { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 10px 12px; border-radius: 10px; background: rgba(0,0,0,0.22); border: 1px solid rgba(255,255,255,0.08); flex-wrap: wrap; }
      .rl-hist-main { flex: 1; min-width: 200px; display: flex; flex-direction: column; gap: 3px; }
      .rl-hist-title { font-size: 13.5px; font-weight: 600; color: #f3f4f6; }
      .rl-hist-sub { font-size: 12px; color: #9ca3af; }
      .rl-hist-btns { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
      .rl-empty { font-size: 12.5px; color: #9ca3af; text-align: center; padding: 14px 6px; }
    `;
    document.head.appendChild(style);
  }

  _q(sel) {
    return this.rootEl.querySelector(`[data-rl="${sel}"]`);
  }

  _bindEvents() {
    const input = this._q("query");
    const drawBtn = this._q("draw");
    drawBtn.addEventListener("click", () => this.draw());
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.draw();
      }
    });
    this._q("chips").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-chip-q]");
      if (!chip) return;
      input.value = chip.dataset.chipQ || "";
      this.rootEl.querySelectorAll(".rl-chip").forEach((c) => c.classList.toggle("is-active", c === chip));
      this.draw();
    });
  }

  async draw() {
    if (this.isDrawing) return;
    this.isDrawing = true;
    const drawBtn = this._q("draw");
    const oldText = drawBtn.textContent;
    drawBtn.disabled = true;
    drawBtn.textContent = "🎲 抽取中...";
    try {
      const query = (this._q("query")?.value || "").trim();
      const allowLarge = !!this._q("allowLarge")?.checked;
      const forceLive = !!this._q("forceLive")?.checked;
      const data = await this.reqJson("/api/roulette/draw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          allow_large: allowLarge,
          force_imslp_live: forceLive,
          last_uid: this.currentPiece?.uid || "",
        }),
      });
      if (!data.ok || !data.piece) {
        this.notify(data.error || "未抽到匹配曲目", "error");
        return;
      }
      this.currentPiece = data.piece;
      this.matchedHint = data.matched_hint || "";
      this.poolCount = data.pool_count || 0;
      this.renderResult();
    } catch (err) {
      this.notify(`抽签失败：${err.message}`, "error");
    } finally {
      this.isDrawing = false;
      drawBtn.disabled = false;
      drawBtn.textContent = oldText;
    }
  }

  renderResult() {
    const mount = this._q("resultMount");
    if (!mount || !this.currentPiece) return;
    const p = this.currentPiece;
    const titleMain = p.title_zh || p.title_orig;
    const titleSub = p.title_zh ? p.title_orig : "";
    const srcBadge = p.source === "imslp_live"
      ? `<span class="rl-pill rl-pill-live">🌐 IMSLP 实时纯独奏</span>`
      : `<span class="rl-pill rl-pill-gold">✨ 精选独奏库</span>`;

    mount.innerHTML = `
      <div class="rl-card rl-result">
        <div class="rl-meta-row">
          ${srcBadge}
          <span class="rl-pill">${escHtml(p.era || "古典独奏")}</span>
          <span class="rl-pill">⏱ ${escHtml(p.duration_label || "适中")}</span>
          ${this.poolCount ? `<span class="rl-muted">候选池 ${this.poolCount} 首</span>` : ""}
        </div>

        <div>
          <div class="rl-piece-zh">${escHtml(titleMain)}</div>
          ${titleSub ? `<div class="rl-piece-orig">${escHtml(titleSub)}</div>` : ""}
          <div class="rl-composer" style="margin-top:4px;">作曲家：<strong>${escHtml(p.composer)}</strong></div>
        </div>

        <p class="rl-intro" data-rl="introText">${escHtml(p.intro)}</p>

        <div class="rl-actions">
          <a class="rl-btn rl-btn-imslp" href="${escHtml(p.imslp_url)}" target="_blank" rel="noopener">📄 打开 IMSLP 乐谱页 ↗</a>
          <button type="button" class="rl-btn rl-btn-primary" data-act="redraw">🎲 换一首</button>
          <button type="button" class="rl-btn" data-act="copy">📋 复制简介+链接</button>
          <button type="button" class="rl-btn" data-act="collect">⭐ 收藏进手账</button>
          <button type="button" class="rl-btn" data-act="enrich" title="调用本机 Qwen4 生成更生动的演奏听点介绍（需先启动 Qwen4）">✨ Qwen4 深度导赏</button>
        </div>

        <div class="rl-note-row">
          <input type="text" class="rl-note-input" data-rl="reqNote" placeholder="备注（可选，例如：给老师点过 / 下次音乐会点）" />
          <button type="button" class="rl-btn rl-btn-ok rl-btn-sm" data-act="markRequested">✅ 标记已点过（防重抽）</button>
          <button type="button" class="rl-btn rl-btn-sm" data-act="markSkipped">🚫 不再抽这首</button>
        </div>
        ${this.matchedHint ? `<div class="rl-muted">${escHtml(this.matchedHint)}</div>` : ""}
      </div>
    `;

    mount.querySelector('[data-act="redraw"]').onclick = () => this.draw();
    mount.querySelector('[data-act="copy"]').onclick = () => this.copyPieceText();
    mount.querySelector('[data-act="collect"]').onclick = () => this.collectPiece();
    mount.querySelector('[data-act="markRequested"]').onclick = () => this.markPiece("requested");
    mount.querySelector('[data-act="markSkipped"]').onclick = () => this.markPiece("skipped");
    mount.querySelector('[data-act="enrich"]').onclick = (ev) => this.enrichIntro(ev.currentTarget);
  }

  async copyPieceText() {
    if (!this.currentPiece) return;
    const p = this.currentPiece;
    const titleLine = p.title_zh ? `${p.title_zh} (${p.title_orig})` : p.title_orig;
    const txt = `🎹 ${p.composer} — ${titleLine}\n⏱ ${p.duration_label}\n📝 ${p.intro}\n📄 IMSLP 乐谱：${p.imslp_url}`;
    try {
      await navigator.clipboard.writeText(txt);
      this.notify("已复制曲目介绍与 IMSLP 链接！");
    } catch {
      prompt("请复制以下曲目信息：", txt);
    }
  }

  async markPiece(status) {
    if (!this.currentPiece) return;
    const note = (this._q("reqNote")?.value || "").trim();
    const query = (this._q("query")?.value || "").trim();
    try {
      const data = await this.reqJson("/api/roulette/mark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ piece: this.currentPiece, status, note, query }),
      });
      if (!data.ok) throw new Error(data.error || "保存失败");
      this.history = data.history || [];
      this.renderHistory();
      this.notify(status === "requested" ? "已标记为「已点过」，下次抽签自动避开！" : "已加入防重抽列表");
    } catch (err) {
      this.notify(err.message, "error");
    }
  }

  async collectPiece() {
    if (!this.currentPiece) return;
    try {
      const data = await this.reqJson("/api/roulette/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ piece: this.currentPiece }),
      });
      if (!data.ok) throw new Error(data.error || "收藏失败");
      this.history = data.history || [];
      this.renderHistory();
      if (this.onPiecesUpdated && data.pieces) this.onPiecesUpdated(data.pieces);
      this.notify("已收藏进你的「练琴手账」（含 IMSLP 链接与介绍）！");
    } catch (err) {
      this.notify(err.message, "error");
    }
  }

  async enrichIntro(btn) {
    if (!this.currentPiece) return;
    const old = btn.textContent;
    btn.disabled = true;
    btn.textContent = "⏳ 生成导赏...";
    try {
      const data = await this.reqJson("/api/roulette/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ piece: this.currentPiece }),
      });
      if (!data.ok) {
        this.notify(data.error || "本地 Qwen4 暂不可用", "error");
        return;
      }
      this.currentPiece.intro = data.intro;
      const el = this._q("introText");
      if (el) el.textContent = data.intro;
      this.notify("已由本地 Qwen4 更新深度导赏！");
    } catch (err) {
      this.notify(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  }

  async loadHistory() {
    try {
      const data = await this.reqJson("/api/roulette/history");
      if (data.ok) {
        this.history = data.items || [];
        this.renderHistory();
      }
    } catch {
      // 离线时静默跳过
    }
  }

  renderHistory() {
    const list = this._q("histList");
    const cnt = this._q("histCount");
    if (cnt) cnt.textContent = `${this.history.length} 条`;
    if (!list) return;
    if (!this.history.length) {
      list.innerHTML = `<div class="rl-empty">暂无点歌记录。抽中喜欢的曲子后，可标记「已点过」防止下次重抽，或一键收藏进练琴手账。</div>`;
      return;
    }
    const statusMap = {
      requested: { text: "✅ 已点过", cls: "rl-pill-gold" },
      saved: { text: "⭐ 已收藏", cls: "rl-pill-live" },
      skipped: { text: "🚫 已跳过", cls: "" },
    };
    list.innerHTML = "";
    this.history.forEach((h) => {
      const sm = statusMap[h.status] || { text: h.status, cls: "" };
      const title = h.title_zh ? `${h.title_zh} (${h.title_orig})` : h.title_orig;
      const row = document.createElement("div");
      row.className = "rl-hist-item";
      row.innerHTML = `
        <div class="rl-hist-main">
          <div class="rl-hist-title">${escHtml(title)}</div>
          <div class="rl-hist-sub">${escHtml(h.composer)} · ${escHtml(h.duration_label || "")}${h.note ? " · 备注：" + escHtml(h.note) : ""}</div>
        </div>
        <div class="rl-hist-btns">
          <span class="rl-pill ${sm.cls}">${sm.text}</span>
          <a class="rl-btn rl-btn-sm rl-btn-imslp" href="${escHtml(h.imslp_url)}" target="_blank" rel="noopener">IMSLP ↗</a>
          <button type="button" class="rl-btn rl-btn-sm" data-del-id="${h.id}" title="移除记录（允许重新被抽到）">移除</button>
        </div>
      `;
      row.querySelector("[data-del-id]").onclick = () => this.deleteHistory(h.id);
      list.appendChild(row);
    });
  }

  async deleteHistory(id) {
    try {
      const data = await this.reqJson(`/api/roulette/history/${id}`, { method: "DELETE" });
      if (data.ok) {
        this.history = data.history || [];
        this.renderHistory();
        this.notify("已移除记录，该曲目可重新被抽到");
      }
    } catch (err) {
      this.notify(err.message, "error");
    }
  }
}
