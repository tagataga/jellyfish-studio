/**
 * 古典 PDF 阅读整理台 + Google Drive 同步 + 局域网扫码直传 iPad
 * - 离线 PDF.js 渲染（无外部 CDN 依赖）
 * - 支持 FP-30X 最低音 A0（MIDI 21）与延音踏板双击免抬手翻页
 * - 支持难点页码书签标记、分类归档一键推送 Google Drive 与离线二维码生成
 */

const BASE_PATH = window.location.pathname.startsWith("/piano") ? "/piano" : "";
const withBase = (p) => `${BASE_PATH}${p.startsWith("/") ? p : "/" + p}`;

const SCORE_CAT_LABEL = {
  czerny849: "车尔尼 849",
  classical_mini: "古典小曲",
  annotated: "已标注",
};

export class LibraryModule {
  constructor({ rootEl, midiBridge, api, onDataChanged }) {
    this.root = rootEl;
    this.midi = midiBridge;
    this.api = api;
    this.onDataChanged = onDataChanged;

    this.scores = [];
    this.pieces = [];
    this.settings = {};
    this.network = {};
    this.gdriveCandidates = [];

    this.activeView = false;
    this.filterCat = "all";
    this.selectedScoreId = null;

    // PDF.js 状态
    this.pdfDoc = null;
    this.currentPage = 1;
    this.totalPages = 0;
    this.scale = 1.28;
    this.rendering = false;

    // 踏板双击翻页检测
    this.lastPedalDownAt = 0;

    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = withBase("/vendor/pdfjs/pdf.worker.min.js");
    }

    this._renderShell();
    this._bindEvents();
  }

  setActiveView(flag) {
    this.activeView = Boolean(flag);
  }

  hydrate({ scores, pieces, settings, network, gdriveCandidates }) {
    if (scores) this.scores = scores;
    if (pieces) this.pieces = pieces;
    if (settings) this.settings = settings;
    if (network) this.network = network;
    if (gdriveCandidates) this.gdriveCandidates = gdriveCandidates;

    this._renderScoreList();
    this._syncGdriveBanner();
    this._populatePieceSelect();

    if (this.selectedScoreId) {
      const still = this.scores.find((s) => s.id === this.selectedScoreId);
      if (still) {
        this._renderBookmarks(still);
      }
    }
  }

  openScoreById(scoreId) {
    const score = this.scores.find((s) => s.id === Number(scoreId));
    if (!score) return;
    this.selectedScoreId = score.id;
    this._renderScoreList();
    this._loadPdf(score);
  }

  _renderShell() {
    this.root.innerHTML = `
      <div class="library-layout">
        <aside class="library-sidebar">
          <div class="section-head">
            <div>
              <h2>古典乐谱台</h2>
              <p class="section-sub">导入 PDF、标注难点页码，一键同步到 Google Drive 或扫码传 iPad。</p>
            </div>
          </div>

          <div class="library-top-actions">
            <button type="button" class="btn btn-primary" id="lib-upload-open">导入本地 PDF</button>
            <button type="button" class="btn btn-subtle" id="lib-sync-gdrive">同步 Google Drive</button>
          </div>

          <div class="imslp-box">
            <input type="search" id="lib-imslp-input" class="field-input" placeholder="IMSLP 检索公版谱，如 Czerny Op.849" />
            <button type="button" class="btn btn-subtle" id="lib-imslp-go">检索</button>
          </div>

          <div class="segmented-bar segmented-bar--compact" id="lib-cat-tabs">
            <button type="button" class="seg-item is-active" data-cat="all">全部</button>
            <button type="button" class="seg-item" data-cat="czerny849">849</button>
            <button type="button" class="seg-item" data-cat="classical_mini">小曲</button>
            <button type="button" class="seg-item" data-cat="annotated">已标注</button>
          </div>

          <div class="score-list" id="lib-score-list"></div>

          <div class="sync-status-card">
            <div class="panel-head">
              <h4>iPad 看谱通道</h4>
              <button type="button" class="link-btn" id="lib-open-qr">扫码传 iPad</button>
            </div>
            <p class="sync-path" id="lib-gdrive-summary">尚未配置 Google Drive 本地同步目录</p>
          </div>
        </aside>

        <section class="pdf-workspace">
          <div class="pdf-toolbar">
            <div class="pdf-toolbar__left">
              <strong id="lib-reader-title">请选择或导入一本 PDF 乐谱</strong>
              <span id="lib-handsfree-hint" class="muted-note">免抬手翻页：轻按 A0（最低音）或双击延音踏板</span>
            </div>
            <div class="pdf-toolbar__controls">
              <button type="button" class="btn btn-subtle btn-sm" id="pdf-prev">上一页</button>
              <span class="tabular pdf-page-indicator" id="pdf-page-indicator">0 / 0</span>
              <button type="button" class="btn btn-subtle btn-sm" id="pdf-next">下一页</button>
              <button type="button" class="btn btn-subtle btn-sm" id="pdf-zoom-out">−</button>
              <button type="button" class="btn btn-subtle btn-sm" id="pdf-zoom-in">+</button>
              <button type="button" class="btn btn-subtle btn-sm" id="pdf-add-bookmark">标记难点页</button>
            </div>
          </div>

          <div class="pdf-stage-split">
            <div class="pdf-canvas-scroller" id="pdf-canvas-scroller">
              <div class="pdf-empty-state" id="pdf-empty-state">
                <p>从左侧点击乐谱开始阅读，或直接将本地 PDF 拖入此区域。</p>
                <p class="muted-note">支持 Roland FP-30X 最低音 A0 键与延音踏板双击免抬手翻页。</p>
              </div>
              <canvas id="pdf-canvas" hidden></canvas>
            </div>

            <aside class="pdf-bookmark-rail" id="pdf-bookmark-rail">
              <div class="panel-head">
                <h4>难点页码书签</h4>
              </div>
              <div id="lib-bookmark-list" class="bookmark-list">
                <p class="empty-hint">打开乐谱后，可随时标记难点页码并同步到 iPad 清单。</p>
              </div>
            </aside>
          </div>
        </section>
      </div>

      <!-- 导入 PDF 弹窗 -->
      <dialog class="studio-dialog" id="lib-upload-dialog">
        <form method="dialog" id="lib-upload-form" class="dialog-form">
          <div class="dialog-head">
            <h3>导入古典乐谱 PDF</h3>
            <button type="button" class="icon-close" data-close-dialog aria-label="关闭">×</button>
          </div>
          <div class="form-grid">
            <label class="form-field form-field--full">
              <span>选择本地 PDF 文件</span>
              <input type="file" id="lib-file-input" accept="application/pdf,.pdf" class="field-input" required />
            </label>
            <label class="form-field">
              <span>乐谱标题</span>
              <input name="title" id="lib-title-input" class="field-input" required placeholder="例如：Czerny Op.849 完整版" />
            </label>
            <label class="form-field">
              <span>作曲家</span>
              <input name="composer" class="field-input" placeholder="例如：Carl Czerny" />
            </label>
            <label class="form-field">
              <span>归档分类（同步 Google Drive 子目录）</span>
              <select name="category" class="field-input">
                <option value="czerny849">车尔尼 849</option>
                <option value="classical_mini">古典小曲</option>
                <option value="annotated">已标注</option>
              </select>
            </label>
            <label class="form-field">
              <span>关联到记忆手账曲目（可选）</span>
              <select name="piece_id" id="lib-piece-select" class="field-input">
                <option value="">暂不关联</option>
              </select>
            </label>
          </div>
          <div class="dialog-actions">
            <button type="button" class="btn btn-subtle" data-close-dialog>取消</button>
            <button type="submit" class="btn btn-primary" id="lib-upload-submit">导入并开始看谱</button>
          </div>
        </form>
      </dialog>

      <!-- iPad 扫码直传弹窗 -->
      <dialog class="studio-dialog" id="lib-qr-dialog">
        <div class="dialog-form">
          <div class="dialog-head">
            <h3>局域网扫码传谱到 iPad</h3>
            <button type="button" class="icon-close" data-close-dialog aria-label="关闭">×</button>
          </div>
          <p class="section-sub">确保 iPad 与本电脑在同一 Wi-Fi 下，用 iPad 相机扫码即可直接看谱或保存到「文件 / forScore / Piascore」。</p>
          <div class="qr-stage">
            <div id="lib-qr-box" class="qr-box"></div>
            <div class="qr-info">
              <div class="qr-url-label">iPad 伴侣谱库地址</div>
              <a id="lib-qr-link" class="qr-url" target="_blank" rel="noopener"></a>
              <div class="muted-note" id="lib-qr-note"></div>
            </div>
          </div>
          <div class="dialog-actions">
            <button type="button" class="btn btn-primary" data-close-dialog>知道了</button>
          </div>
        </div>
      </dialog>
    `;
  }

  _bindEvents() {
    const catTabs = this.root.querySelector("#lib-cat-tabs");
    catTabs.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cat]");
      if (!btn) return;
      this.filterCat = btn.dataset.cat;
      catTabs.querySelectorAll(".seg-item").forEach((el) => el.classList.toggle("is-active", el === btn));
      this._renderScoreList();
    });

    // IMSLP 快捷检索
    const doImslp = () => {
      const q = this.root.querySelector("#lib-imslp-input").value.trim() || "Czerny Op.849";
      const url = `https://imslp.org/index.php?title=Special:Search&search=${encodeURIComponent(q)}`;
      window.open(url, "_blank", "noopener");
    };
    this.root.querySelector("#lib-imslp-go").addEventListener("click", doImslp);
    this.root.querySelector("#lib-imslp-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        doImslp();
      }
    });

    // 导入弹窗
    const uploadDialog = this.root.querySelector("#lib-upload-dialog");
    this.root.querySelector("#lib-upload-open").addEventListener("click", () => uploadDialog.showModal());
    uploadDialog.querySelectorAll("[data-close-dialog]").forEach((b) =>
      b.addEventListener("click", () => uploadDialog.close())
    );

    const fileInput = this.root.querySelector("#lib-file-input");
    const titleInput = this.root.querySelector("#lib-title-input");
    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (file && !titleInput.value.trim()) {
        titleInput.value = file.name.replace(/\.pdf$/i, "");
      }
    });

    this.root.querySelector("#lib-upload-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const file = fileInput.files?.[0];
      if (!file) return;
      const fd = new FormData(e.target);
      await this._uploadPdfFile(file, {
        title: String(fd.get("title") || file.name.replace(/\.pdf$/i, "")),
        composer: String(fd.get("composer") || ""),
        category: String(fd.get("category") || "czerny849"),
        pieceId: String(fd.get("piece_id") || ""),
      });
      e.target.reset();
      uploadDialog.close();
    });

    // 拖拽 PDF 直接上传
    const scroller = this.root.querySelector("#pdf-canvas-scroller");
    scroller.addEventListener("dragover", (e) => {
      e.preventDefault();
      scroller.classList.add("is-dragover");
    });
    scroller.addEventListener("dragleave", () => scroller.classList.remove("is-dragover"));
    scroller.addEventListener("drop", async (e) => {
      e.preventDefault();
      scroller.classList.remove("is-dragover");
      const file = [...(e.dataTransfer?.files || [])].find((f) => f.name.toLowerCase().endsWith(".pdf"));
      if (file) {
        await this._uploadPdfFile(file, {
          title: file.name.replace(/\.pdf$/i, ""),
          composer: "",
          category: "czerny849",
          pieceId: "",
        });
      }
    });

    // PDF 翻页与缩放（顶栏按钮翻 1 页；谱面左右滑动与点击左右空白区统一翻 2 页）
    this.root.querySelector("#pdf-prev").addEventListener("click", () => this.turnPage(-1));
    this.root.querySelector("#pdf-next").addEventListener("click", () => this.turnPage(1));
    this.root.querySelector("#pdf-zoom-in").addEventListener("click", () => {
      this.scale = Math.min(2.6, +(this.scale + 0.16).toFixed(2));
      this._renderCurrentPage();
    });
    this.root.querySelector("#pdf-zoom-out").addEventListener("click", () => {
      this.scale = Math.max(0.6, +(this.scale - 0.16).toFixed(2));
      this._renderCurrentPage();
    });

    // 乐谱与同步页：同样支持左右滑动翻 2 页 + 点击 PDF 两侧空白区翻 2 页
    let libSwipeStart = null;
    let libLastSwipeAt = 0;
    scroller.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length === 1 && this.pdfDoc) {
          const t = e.touches[0];
          const maxX = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
          libSwipeStart = {
            x: t.clientX,
            y: t.clientY,
            t: performance.now(),
            atLeftEdge: scroller.scrollLeft <= 4,
            atRightEdge: maxX <= 4 || scroller.scrollLeft >= maxX - 4,
          };
        } else {
          libSwipeStart = null;
        }
      },
      { passive: true }
    );
    scroller.addEventListener("touchend", (e) => {
      if (!libSwipeStart || e.changedTouches.length !== 1 || !this.pdfDoc) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - libSwipeStart.x;
      const dy = t.clientY - libSwipeStart.y;
      const dt = performance.now() - libSwipeStart.t;
      if (Math.abs(dx) >= 58 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 700) {
        if (dx < 0 && libSwipeStart.atRightEdge) {
          libLastSwipeAt = performance.now();
          this.turnPage(2);
        } else if (dx > 0 && libSwipeStart.atLeftEdge) {
          libLastSwipeAt = performance.now();
          this.turnPage(-2);
        }
      }
      libSwipeStart = null;
    });
    scroller.addEventListener("click", (e) => {
      if (!this.pdfDoc) return;
      if (performance.now() - libLastSwipeAt < 320) return;
      if (e.target.closest?.("canvas, button, a, input")) return;
      const rect = scroller.getBoundingClientRect();
      if (!rect.width) return;
      const isRightHalf = e.clientX >= rect.left + rect.width / 2;
      this.turnPage(isRightHalf ? 2 : -2);
    });

    // 标记当前页为难点
    this.root.querySelector("#pdf-add-bookmark").addEventListener("click", async () => {
      const score = this.scores.find((s) => s.id === this.selectedScoreId);
      if (!score || !this.totalPages) return;
      const label = window.prompt(`为第 ${this.currentPage} 页添加难点说明：`, `第 ${this.currentPage} 页难点`);
      if (!label) return;
      const bookmarks = [...(score.bookmarks || []), { page: this.currentPage, label: label.trim() }];
      const res = await this.api.patch(`/api/scores/${score.id}`, { bookmarks });
      if (res.ok) {
        this.scores = res.scores;
        this._renderScoreList();
        this._renderBookmarks(this.scores.find((s) => s.id === score.id));
        this.onDataChanged?.({ scores: res.scores, toast: `已标记第 ${this.currentPage} 页难点` });
      }
    });

    // 一键同步 Google Drive
    this.root.querySelector("#lib-sync-gdrive").addEventListener("click", async () => {
      let targetDir = (this.settings.gdrive_sync_dir || "").trim();
      if (!targetDir) {
        const defaultHint = this.gdriveCandidates[0] || "G:\\我的云端硬盘\\FP30X-Piano-Scores";
        const entered = window.prompt("请输入本机 Google Drive 同步文件夹路径（会自动按分类建子目录）：", defaultHint);
        if (!entered) return;
        targetDir = entered.trim();
      }
      const res = await this.api.post("/api/scores/sync-gdrive", { gdrive_sync_dir: targetDir });
      if (res.ok) {
        this.scores = res.scores;
        this.settings.gdrive_sync_dir = res.target_root;
        this._syncGdriveBanner();
        this._renderScoreList();
        this.onDataChanged?.({
          scores: res.scores,
          settings: this.settings,
          toast: `已同步 ${res.synced_count} 本 PDF 及批注清单到 Google Drive 目录`,
        });
      } else {
        this.onDataChanged?.({ toast: res.error || "同步失败", toastKind: "error" });
      }
    });

    // 扫码传 iPad 弹窗
    const qrDialog = this.root.querySelector("#lib-qr-dialog");
    this.root.querySelector("#lib-open-qr").addEventListener("click", () => {
      this._renderQrDialog();
      qrDialog.showModal();
    });
    qrDialog.querySelectorAll("[data-close-dialog]").forEach((b) =>
      b.addEventListener("click", () => qrDialog.close())
    );

    // 键盘方向键翻页
    window.addEventListener("keydown", (e) => {
      if (!this.activeView || !this.pdfDoc) return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        this.turnPage(1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        this.turnPage(-1);
      }
    });

    // FP-30X 免抬手翻页：最低音 A0 (MIDI 21) 下一页，A#0 (MIDI 22) 上一页
    this.midi.on("noteon", ({ midi, source }) => {
      if (!this.activeView || !this.pdfDoc || source === "demo") return;
      const triggerNote = Number(this.settings.page_turn_midi_note || 21);
      if (midi === triggerNote) {
        this.turnPage(1);
        this.onDataChanged?.({ toast: "已通过 A0 键翻至下一页" });
      } else if (midi === triggerNote + 1) {
        this.turnPage(-1);
        this.onDataChanged?.({ toast: "已通过 A#0 键返回上一页" });
      }
    });

    // 延音踏板双击翻页（450ms 内连踩两下）
    this.midi.on("pedal", ({ down }) => {
      if (!this.activeView || !this.pdfDoc || !down) return;
      if (String(this.settings.page_turn_pedal_double_tap) !== "1") return;
      const now = performance.now();
      if (now - this.lastPedalDownAt < 450) {
        this.lastPedalDownAt = 0;
        this.turnPage(1);
        this.onDataChanged?.({ toast: "已通过延音踏板双击翻至下一页" });
      } else {
        this.lastPedalDownAt = now;
      }
    });
  }

  async _uploadPdfFile(file, meta) {
    const res = await fetch(withBase("/api/scores/upload"), {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/pdf",
        "X-Score-Filename": encodeURIComponent(file.name),
        "X-Score-Title": encodeURIComponent(meta.title),
        "X-Score-Composer": encodeURIComponent(meta.composer),
        "X-Score-Category": encodeURIComponent(meta.category),
        "X-Score-Piece-Id": meta.pieceId || "",
      },
      body: file,
    });
    const data = await res.json();
    if (data.ok) {
      this.scores = data.scores;
      this.onDataChanged?.({ scores: data.scores, toast: `已导入《${meta.title}》` });
      this.openScoreById(data.id);
    } else {
      this.onDataChanged?.({ toast: data.error || "导入 PDF 失败", toastKind: "error" });
    }
  }

  _populatePieceSelect() {
    const sel = this.root.querySelector("#lib-piece-select");
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML =
      `<option value="">暂不关联</option>` +
      this.pieces.map((p) => `<option value="${p.id}">${p.title}</option>`).join("");
    sel.value = prev;
  }

  _syncGdriveBanner() {
    const el = this.root.querySelector("#lib-gdrive-summary");
    if (!el) return;
    const dir = (this.settings.gdrive_sync_dir || "").trim();
    if (dir) {
      el.textContent = `同步目录：${dir}`;
    } else if (this.gdriveCandidates.length > 0) {
      el.textContent = `已探测到 Google Drive，点击上方按钮一键同步`;
    } else {
      el.textContent = `未配置本地同步目录，可使用右侧扫码直传 iPad`;
    }
  }

  _renderScoreList() {
    const listEl = this.root.querySelector("#lib-score-list");
    const items = this.scores.filter((s) => {
      if (this.filterCat === "all") return true;
      if (this.filterCat === "annotated") return s.category === "annotated" || (s.bookmarks?.length || 0) > 0;
      return s.category === this.filterCat;
    });

    if (items.length === 0) {
      listEl.innerHTML = `<p class="empty-hint">还没有导入 PDF 乐谱。可先用上方 IMSLP 搜索下载，再拖进来整理。</p>`;
      return;
    }

    listEl.innerHTML = items
      .map((s) => {
        const active = s.id === this.selectedScoreId ? "is-selected" : "";
        const bmCount = s.bookmarks?.length || 0;
        const syncText = s.synced_at ? "已同步 Drive" : "仅本机";
        return `
          <div class="score-row ${active}" data-score-id="${s.id}">
            <button type="button" class="score-row__main" data-open-score="${s.id}">
              <strong>${s.title}</strong>
              <span class="score-row__meta">
                ${SCORE_CAT_LABEL[s.category] || "乐谱"} · 第 ${s.last_page || 1} 页${bmCount ? ` · ${bmCount} 处难点` : ""} · ${syncText}
              </span>
            </button>
            <button type="button" class="icon-trash" data-del-score="${s.id}" title="删除乐谱">×</button>
          </div>
        `;
      })
      .join("");

    listEl.onclick = async (e) => {
      const delBtn = e.target.closest("[data-del-score]");
      if (delBtn) {
        const id = Number(delBtn.dataset.delScore);
        if (!window.confirm("确定从本地谱库删除这本 PDF 吗？")) return;
        const res = await this.api.del(`/api/scores/${id}`);
        if (res.ok) {
          if (this.selectedScoreId === id) {
            this.selectedScoreId = null;
            this.pdfDoc = null;
            this.root.querySelector("#pdf-canvas").hidden = true;
            this.root.querySelector("#pdf-empty-state").hidden = false;
          }
          this.scores = res.scores;
          this._renderScoreList();
          this.onDataChanged?.({ scores: res.scores, toast: "已删除乐谱" });
        }
        return;
      }
      const openBtn = e.target.closest("[data-open-score]");
      if (openBtn) {
        this.openScoreById(Number(openBtn.dataset.openScore));
      }
    };
  }

  async _loadPdf(score) {
    this.root.querySelector("#lib-reader-title").textContent = score.title;
    this._renderBookmarks(score);

    if (!window.pdfjsLib) {
      this.onDataChanged?.({ toast: "离线 PDF.js 未加载", toastKind: "error" });
      return;
    }

    try {
      const url = withBase(`/api/scores/${score.id}/file`);
      const loadingTask = window.pdfjsLib.getDocument({ url, withCredentials: true });
      this.pdfDoc = await loadingTask.promise;
      this.totalPages = this.pdfDoc.numPages;
      this.currentPage = Math.max(1, Math.min(this.totalPages, score.last_page || 1));

      this.root.querySelector("#pdf-empty-state").hidden = true;
      this.root.querySelector("#pdf-canvas").hidden = false;

      if (score.page_count !== this.totalPages) {
        this.api.patch(`/api/scores/${score.id}`, { page_count: this.totalPages }).catch(() => {});
      }
      await this._renderCurrentPage();
    } catch (err) {
      this.onDataChanged?.({ toast: `PDF 解析失败：${err.message}`, toastKind: "error" });
    }
  }

  async _renderCurrentPage() {
    if (!this.pdfDoc || this.rendering) return;
    this.rendering = true;
    try {
      const page = await this.pdfDoc.getPage(this.currentPage);
      const viewport = page.getViewport({ scale: this.scale });
      const canvas = this.root.querySelector("#pdf-canvas");
      const ctx = canvas.getContext("2d");
      const dpr = window.devicePixelRatio || 1;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      await page.render({ canvasContext: ctx, viewport }).promise;
      this.root.querySelector("#pdf-page-indicator").textContent = `${this.currentPage} / ${this.totalPages}`;

      if (this.selectedScoreId) {
        this.api.patch(`/api/scores/${this.selectedScoreId}`, { last_page: this.currentPage }).catch(() => {});
      }
    } finally {
      this.rendering = false;
    }
  }

  turnPage(delta) {
    if (!this.pdfDoc) return;
    const next = Math.max(1, Math.min(this.totalPages, this.currentPage + delta));
    if (next === this.currentPage) return;
    this.currentPage = next;
    this._renderCurrentPage();
  }

  _renderBookmarks(score) {
    const el = this.root.querySelector("#lib-bookmark-list");
    const bms = score?.bookmarks || [];
    if (bms.length === 0) {
      el.innerHTML = `<p class="empty-hint">暂无难点标记，点击上方「标记难点页」随时记录。</p>`;
      return;
    }
    el.innerHTML = bms
      .map(
        (bm, idx) => `
        <div class="bookmark-item">
          <button type="button" class="bookmark-jump" data-jump-page="${bm.page}">
            <strong class="tabular">P.${bm.page}</strong>
            <span>${bm.label}</span>
          </button>
          <button type="button" class="icon-trash" data-del-bm="${idx}" title="移除标记">×</button>
        </div>`
      )
      .join("");

    el.onclick = async (e) => {
      const del = e.target.closest("[data-del-bm]");
      if (del) {
        const next = bms.filter((_, i) => i !== Number(del.dataset.delBm));
        const res = await this.api.patch(`/api/scores/${score.id}`, { bookmarks: next });
        if (res.ok) {
          this.scores = res.scores;
          this._renderScoreList();
          this._renderBookmarks(this.scores.find((s) => s.id === score.id));
        }
        return;
      }
      const jump = e.target.closest("[data-jump-page]");
      if (jump && this.pdfDoc) {
        this.currentPage = Math.max(1, Math.min(this.totalPages, Number(jump.dataset.jumpPage)));
        this._renderCurrentPage();
      }
    };
  }

  _renderQrDialog() {
    const ipadUrl = this.network.ipad_url || `${window.location.origin}/ipad.html`;
    const linkEl = this.root.querySelector("#lib-qr-link");
    linkEl.href = ipadUrl;
    linkEl.textContent = ipadUrl;

    const noteEl = this.root.querySelector("#lib-qr-note");
    noteEl.textContent =
      this.network.lan_ip === "127.0.0.1"
        ? "当前未检测到局域网 IP，连接 Wi-Fi 后刷新页面即可生成局域网直连码。"
        : "若 iPad 无法打开，请确认 Windows 防火墙允许本机 Python 局域网入站。";

    const box = this.root.querySelector("#lib-qr-box");
    if (window.qrcode) {
      const qr = window.qrcode(0, "M");
      qr.addData(ipadUrl);
      qr.make();
      box.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 3 });
    } else {
      box.innerHTML = `<p class="empty-hint">二维码组件未加载，请直接在 iPad 输入右侧网址。</p>`;
    }
  }
}
