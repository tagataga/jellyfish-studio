/**
 * Jellyfish Studio · 轻量三语支持（简体中文 / 日本語 / English）
 * 零外部依赖；支持首次按浏览器语言自动识别，手动切换后由 prefs 持久化。
 */

export const SUPPORTED_LANGS = Object.freeze(["zh", "ja", "en"]);
export const HTML_LANG = Object.freeze({ zh: "zh-CN", ja: "ja", en: "en" });

export function normalizeLang(value) {
  if (typeof value !== "string") return undefined;
  const code = value.trim().toLowerCase();
  if (code === "ja" || code.startsWith("ja-")) return "ja";
  if (code === "en" || code.startsWith("en-")) return "en";
  if (code === "zh" || code.startsWith("zh-")) return "zh";
  return undefined;
}

export function detectBrowserLang(nav = globalThis.navigator) {
  const candidates = Array.isArray(nav?.languages) && nav.languages.length
    ? nav.languages
    : [nav?.language];
  for (const item of candidates) {
    const matched = normalizeLang(item);
    if (matched) return matched;
  }
  return "zh";
}

const MESSAGES = {
  zh: {
    pageTitle: "Jellyfish Studio · 88 键施坦威演奏台",
    pageDesc: "88 键施坦威钢琴演奏台，支持 MIDI、PDF 乐谱与离线演奏。",
    audioEnter: "轻触进入演奏台",
    audioEntryHint: "iPhone / iPad 如无声，请检查静音开关。",
    settings: "设置",
    settingsTitle: "设置",
    close: "关闭",
    languageLegend: "语言",
    languageLabel: "界面语言",
    touchLegend: "手感",
    prefGlissando: "滑奏",
    prefLeverVelocity: "力度感应",
    prefSplitKey: "一指双键",
    prefGestureLock: "防误触锁",
    prefVelocityHints: "力度提示",
    keyStyleLabel: "键盘外观",
    classicKeys: "经典平面",
    concertKeys: "音乐厅 · 立体琴键",
    creditAll: "Steinway B 采样：University of Iowa（Iowa MIS）\n示范 MIDI：ASAP Dataset（CC BY-NC-SA 4.0，非商业用途）\nPDF 阅读：PDF.js（Apache-2.0） · 代码：MITNC-1.0",
    dockReady: "88 键就绪",
    dockNoteReadout: ({ note, vel }) => `${note} · 力度 ${vel}`,
    dockVoice: "音色",
    voiceSteinway: "施坦威实录",
    voiceWarm: "温润三角琴",
    voiceUpright: "立式琴房",
    voiceBright: "明亮音乐厅",
    dockModeDual: "双排 88 键",
    dockModeZoom: "等比大键",
    dockZoomGroup: "键盘缩放",
    dockZoomOut: "缩小键盘",
    dockZoomIn: "放大键盘",
    dockZoomLabel: "键盘缩放",
    dockWhiteKeys: ({ n }) => `${n}白键`,
    dockOctDown: "降八度（[）",
    dockOctUp: "升八度（]）",
    dockKeyHints: "键位",
    dockVolume: "音量",
    dockStopDemo: "停止",
    dockCollapse: "收起",
    dockExpand: "展开",
    dockAria: "88 键施坦威钢琴",
    minimapAria: "88 键音区导览条",
    midiChecking: "探测 MIDI…",
    midiUnsupported: "不支持 Web MIDI",
    midiDenied: "未授权 MIDI",
    midiConnected: ({ device }) => `MIDI：${device}`,
    midiDisconnected: "MIDI 未连接",
    midiOctave: ({ base }) => `MIDI 未连接（C${base}–E${base + 2}）`,
    stageDynTitle: "施坦威三层力度（pp / mf / ff）",
    velocityHintBar: "键根 pp · 中段 mf · 键尖 ff",
    stageDemoTitle: "试听曲库",
    stageScoreTitle: "双页乐谱",
    stageStaffTitle: "实时大谱表",
    metroTitle: "节拍器与记谱",
    metroTempo: "速度",
    metroMeter: "拍号",
    metroVolume: "节拍音量",
    metroKey: "调号",
    metroAuto: "自动",
    metroStart: "开始",
    metroStop: "停止",
    metroHint: "拍数 1–32，分母为 1、2、4、8、16 或 32。可输入 2+2+3/8。",
    stageTuningTitle: "标准音高 A4 = 440 / 442 Hz",
    stageSpaceTitle: "声场（Dry / Salon / Hall）",
    stageLeverTitle: "触键力度曲线",
    stageGlissTitle: "滑奏",
    stageSplitTitle: "一指双键",
    stageTouchLockTitle: "防误触锁",
    stagePureTitle: "纯享全屏",
    stageHalfTitle: "半屏键盘",
    stageReplayTitle: "回放",
    stageExportMidTitle: "导出 MIDI",
    stageExportPdfTitle: "导出乐谱 PDF",
    stageClearTitle: "清空记录",
    stageNotesEmpty: "0 音",
    stageNotesCount: ({ groups, notes }) => `${groups} 组 · ${notes} 音`,
    scoreEmptyHint: "点 + PDF 打开本地乐谱",
    scoreEmptySub: "双指缩放 · 左右滑翻页 · ‹ › 单页微调",
    scoreSelectLabel: ({ n }) => `乐谱 (${n})`,
    scoreLocalGroup: "本地乐谱",
    scoreOpenPdf: "打开本地 PDF",
    scorePrevPage: "上一页",
    scoreNextPage: "下一页",
    scoreZoom: "缩放乐谱",
    scoreZoomReset: "适合页面",
    scoreSpread1: "单页",
    scoreSpread2: "双页",
    scoreBarRestore: "展开工具栏",
    scoreBarCollapse: "收起工具栏",
    scoreClose: "关闭乐谱",
    pedalAria: "延音踏板",
    pedalLockTitle: "锁定踏板",
    jukeboxTitle: "试听曲库",
    jukeboxFiltersAria: "按流派筛选",
    jukeboxImportPack: "+ 曲库包",
    jukeboxImportPackTitle: "导入 .jfpack.json 曲库包或收藏 .mid",
    jukeboxImportMidi: "+ MIDI",
    jukeboxImportMidiTitle: "打开本地 .mid 即时试听",
    transportPause: "暂停",
    transportResume: "继续",
    transportSeek: "进度",
    transportTempo: "速度",
    playBadge: "▶ 试听",
    stopBadge: "■ 停止",
    playVerb: "试听",
    stopVerb: "停止",
    similarBtn: "相似",
    similarNext: "相似 ›",
    similarMore: "更多相似",
    similarBack: "← 返回",
    similarHeading: ({ title }) => `与《${title}》相似`,
    similarToggleAria: ({ name }) => `与${name}相似的曲目`,
    similarPivotAria: ({ name }) => `以${name}推荐相似曲目`,
    loadMoreTracks: ({ n }) => `更多曲目（余 ${n} 首）`,
    packMeta: ({ name, n }) => `${name} · ${n} 首（仅存本机）`,
    packRemove: "移除",
    toastDemoPlaying: ({ name }) => `正在示范演奏：${name}`,
    toastSamplesReady: ({ pp, mf, ff }) => `🎹 施坦威采样就绪（pp ${pp} · mf ${mf} · ff ${ff}）`,
    toastPackRemoved: ({ name }) => `已移除曲库包：${name}`,
    toastPackImported: ({ summary }) => `已导入：${summary}`,
    toastPackError: ({ msg }) => `导入失败：${msg}`,
    toastPackCount: ({ name, n }) => `${name}（${n} 首）`,
    toastFavoritesAdded: ({ n }) => `本地收藏 +${n} 首`,
    toastPackPickHint: "请选择 .jfpack.json 或 .mid 文件",
    toastMidiError: ({ msg }) => `MIDI 解析失败：${msg}`,
    toastExportMid: ({ fn }) => `已导出 MIDI：${fn}`,
    toastExportPdf: ({ fn }) => `已导出乐谱 PDF：${fn}`,
    toastExportPdfError: ({ msg }) => `PDF 导出失败：${msg}`,
    toastPdfEngineMissing: "PDF 引擎尚未就绪",
    toastPdfError: ({ msg }) => `PDF 加载失败：${msg}`,
    demoLabel: "Demo",
    playingLabel: "Playing",
  },
  ja: {
    pageTitle: "Jellyfish Studio · 88鍵スタインウェイ",
    pageDesc: "MIDI・PDF楽譜・オフライン演奏対応の88鍵ピアノステージ。",
    audioEnter: "タップして開始",
    audioEntryHint: "iPhone / iPad で音が出ない場合は消音モードを確認してください。",
    settings: "設定",
    settingsTitle: "設定",
    close: "閉じる",
    languageLegend: "言語",
    languageLabel: "表示言語",
    touchLegend: "タッチ",
    prefGlissando: "グリッサンド",
    prefLeverVelocity: "ベロシティ",
    prefSplitKey: "1本指2鍵",
    prefGestureLock: "誤操作ロック",
    prefVelocityHints: "強弱ガイド",
    keyStyleLabel: "鍵盤の外観",
    classicKeys: "クラシック（平面）",
    concertKeys: "ホール（立体鍵盤）",
    creditAll: "Steinway B 音源：University of Iowa（Iowa MIS）\nデモMIDI：ASAP Dataset（CC BY-NC-SA 4.0・非商用）\nPDF表示：PDF.js（Apache-2.0） · コード：MITNC-1.0",
    dockReady: "88鍵 準備完了",
    dockNoteReadout: ({ note, vel }) => `${note} · 強さ ${vel}`,
    dockVoice: "音色",
    voiceSteinway: "スタインウェイ実録",
    voiceWarm: "ウォーム・グランド",
    voiceUpright: "アップライト",
    voiceBright: "コンサート",
    dockModeDual: "2段 88鍵",
    dockModeZoom: "等倍ズーム",
    dockZoomGroup: "鍵盤ズーム",
    dockZoomOut: "縮小",
    dockZoomIn: "拡大",
    dockZoomLabel: "鍵盤ズーム",
    dockWhiteKeys: ({ n }) => `${n}白鍵`,
    dockOctDown: "1オクターブ下（[）",
    dockOctUp: "1オクターブ上（]）",
    dockKeyHints: "キー",
    dockVolume: "音量",
    dockStopDemo: "停止",
    dockCollapse: "収納",
    dockExpand: "展開",
    dockAria: "88鍵スタインウェイピアノ",
    minimapAria: "88鍵オーバービュー",
    midiChecking: "MIDI 確認中…",
    midiUnsupported: "Web MIDI 非対応",
    midiDenied: "MIDI 未許可",
    midiConnected: ({ device }) => `MIDI：${device}`,
    midiDisconnected: "MIDI 未接続",
    midiOctave: ({ base }) => `MIDI 未接続（C${base}–E${base + 2}）`,
    stageDynTitle: "スタインウェイ3層強弱（pp / mf / ff）",
    velocityHintBar: "奥 pp · 中央 mf · 手前 ff",
    stageDemoTitle: "デモ曲集",
    stageScoreTitle: "楽譜スタンド",
    stageStaffTitle: "リアルタイム大譜表",
    metroTitle: "メトロノームと記譜",
    metroTempo: "テンポ",
    metroMeter: "拍子",
    metroVolume: "クリック音量",
    metroKey: "調号",
    metroAuto: "自動",
    metroStart: "開始",
    metroStop: "停止",
    metroHint: "拍数は 1～32、分母は 1、2、4、8、16、32。2+2+3/8 も使えます。",
    stageTuningTitle: "基準ピッチ A4 = 440 / 442 Hz",
    stageSpaceTitle: "響き（Dry / Salon / Hall）",
    stageLeverTitle: "タッチ強弱カーブ",
    stageGlissTitle: "グリッサンド",
    stageSplitTitle: "1本指2鍵",
    stageTouchLockTitle: "誤操作ロック",
    stagePureTitle: "フルスクリーン",
    stageHalfTitle: "半画面キーボード",
    stageReplayTitle: "再生",
    stageExportMidTitle: "MIDI 書き出し",
    stageExportPdfTitle: "楽譜 PDF 書き出し",
    stageClearTitle: "記録をクリア",
    stageNotesEmpty: "0音",
    stageNotesCount: ({ groups, notes }) => `${groups}組 · ${notes}音`,
    scoreEmptyHint: "+ PDF で手元の楽譜を開く",
    scoreEmptySub: "ピンチで拡大 · スワイプでめくり · ‹ › で1頁送り",
    scoreSelectLabel: ({ n }) => `楽譜 (${n})`,
    scoreLocalGroup: "ローカル楽譜",
    scoreOpenPdf: "PDFを開く",
    scorePrevPage: "前のページ",
    scoreNextPage: "次のページ",
    scoreZoom: "楽譜ズーム",
    scoreZoomReset: "画面に合わせる",
    scoreSpread1: "1ページ",
    scoreSpread2: "見開き",
    scoreBarRestore: "ツールバーを表示",
    scoreBarCollapse: "ツールバーを隠す",
    scoreClose: "楽譜を閉じる",
    pedalAria: "サステインペダル",
    pedalLockTitle: "ペダル固定",
    jukeboxTitle: "デモ曲集",
    jukeboxFiltersAria: "ジャンル絞り込み",
    jukeboxImportPack: "+ 曲集",
    jukeboxImportPackTitle: ".jfpack.json 曲集の読込・.mid 保存",
    jukeboxImportMidi: "+ MIDI",
    jukeboxImportMidiTitle: "ローカル .mid をすぐ再生",
    transportPause: "一時停止",
    transportResume: "再開",
    transportSeek: "位置",
    transportTempo: "速度",
    playBadge: "▶ 再生",
    stopBadge: "■ 停止",
    playVerb: "再生",
    stopVerb: "停止",
    similarBtn: "類似",
    similarNext: "類似 ›",
    similarMore: "もっと見る",
    similarBack: "← 戻る",
    similarHeading: ({ title }) => `「${title}」に近い曲`,
    similarToggleAria: ({ name }) => `${name}に近い曲`,
    similarPivotAria: ({ name }) => `${name}から近い曲を探す`,
    loadMoreTracks: ({ n }) => `さらに表示（残り ${n} 曲）`,
    packMeta: ({ name, n }) => `${name} · ${n}曲（端末保存）`,
    packRemove: "削除",
    toastDemoPlaying: ({ name }) => `演奏中：${name}`,
    toastSamplesReady: ({ pp, mf, ff }) => `🎹 スタインウェイ音源準備完了（pp ${pp} · mf ${mf} · ff ${ff}）`,
    toastPackRemoved: ({ name }) => `曲集を削除しました：${name}`,
    toastPackImported: ({ summary }) => `読み込みました：${summary}`,
    toastPackError: ({ msg }) => `読み込み失敗：${msg}`,
    toastPackCount: ({ name, n }) => `${name}（${n}曲）`,
    toastFavoritesAdded: ({ n }) => `マイ保存 +${n}曲`,
    toastPackPickHint: ".jfpack.json または .mid を選択してください",
    toastMidiError: ({ msg }) => `MIDI 読み込み失敗：${msg}`,
    toastExportMid: ({ fn }) => `MIDI を保存しました：${fn}`,
    toastExportPdf: ({ fn }) => `楽譜 PDF を保存しました：${fn}`,
    toastExportPdfError: ({ msg }) => `PDF 書き出し失敗：${msg}`,
    toastPdfEngineMissing: "PDF エンジンの準備中です",
    toastPdfError: ({ msg }) => `PDF 読み込み失敗：${msg}`,
    demoLabel: "Demo",
    playingLabel: "Playing",
  },
  en: {
    pageTitle: "Jellyfish Studio · 88-Key Steinway",
    pageDesc: "88-key Steinway piano stage with MIDI, PDF scores, and offline playback.",
    audioEnter: "Tap to Play",
    audioEntryHint: "On iPhone or iPad, check the silent switch if there is no sound.",
    settings: "Settings",
    settingsTitle: "Settings",
    close: "Close",
    languageLegend: "Language",
    languageLabel: "Interface",
    touchLegend: "Touch",
    prefGlissando: "Glissando",
    prefLeverVelocity: "Touch Velocity",
    prefSplitKey: "Split-Key",
    prefGestureLock: "Gesture Lock",
    prefVelocityHints: "Velocity Zones",
    keyStyleLabel: "Keyboard style",
    classicKeys: "Classic · Flat",
    concertKeys: "Concert · 3D keys",
    creditAll: "Steinway B samples: University of Iowa (Iowa MIS)\nDemo MIDI: ASAP Dataset (CC BY-NC-SA 4.0, non-commercial)\nPDF viewer: PDF.js (Apache-2.0) · Code: MITNC-1.0",
    dockReady: "88 Keys Ready",
    dockNoteReadout: ({ note, vel }) => `${note} · Vel ${vel}`,
    dockVoice: "Voice",
    voiceSteinway: "Steinway Grand",
    voiceWarm: "Warm Grand",
    voiceUpright: "Upright",
    voiceBright: "Concert Bright",
    dockModeDual: "Dual-Tier 88 Keys",
    dockModeZoom: "1:1 Proportional",
    dockZoomGroup: "Keyboard zoom",
    dockZoomOut: "Zoom out",
    dockZoomIn: "Zoom in",
    dockZoomLabel: "Keyboard zoom",
    dockWhiteKeys: ({ n }) => `${n} keys`,
    dockOctDown: "Octave down ([)",
    dockOctUp: "Octave up (])",
    dockKeyHints: "Keys",
    dockVolume: "Volume",
    dockStopDemo: "Stop",
    dockCollapse: "Hide",
    dockExpand: "Show",
    dockAria: "88-key Steinway piano",
    minimapAria: "88-key overview",
    midiChecking: "Checking MIDI…",
    midiUnsupported: "No Web MIDI",
    midiDenied: "MIDI Denied",
    midiConnected: ({ device }) => `MIDI: ${device}`,
    midiDisconnected: "No MIDI",
    midiOctave: ({ base }) => `No MIDI (C${base}–E${base + 2})`,
    stageDynTitle: "Steinway 3-layer dynamics (pp / mf / ff)",
    velocityHintBar: "Top pp · Mid mf · Edge ff",
    stageDemoTitle: "Repertoire",
    stageScoreTitle: "Score Stand",
    stageStaffTitle: "Live Grand Staff",
    metroTitle: "Metronome & notation",
    metroTempo: "Tempo",
    metroMeter: "Meter",
    metroVolume: "Click volume",
    metroKey: "Key signature",
    metroAuto: "Auto",
    metroStart: "Start",
    metroStop: "Stop",
    metroHint: "Use 1–32 beats over 1, 2, 4, 8, 16 or 32. Try 2+2+3/8.",
    stageTuningTitle: "Concert Pitch A4 = 440 / 442 Hz",
    stageSpaceTitle: "Acoustic Space (Dry / Salon / Hall)",
    stageLeverTitle: "Touch Velocity Curve",
    stageGlissTitle: "Glissando",
    stageSplitTitle: "Split-Key",
    stageTouchLockTitle: "Gesture Lock",
    stagePureTitle: "Fullscreen",
    stageHalfTitle: "Half-Height Keyboard",
    stageReplayTitle: "Replay",
    stageExportMidTitle: "Export MIDI",
    stageExportPdfTitle: "Export Score PDF",
    stageClearTitle: "Clear",
    stageNotesEmpty: "0 notes",
    stageNotesCount: ({ groups, notes }) => `${groups} groups · ${notes} notes`,
    scoreEmptyHint: "Tap + PDF to open a score",
    scoreEmptySub: "Pinch to zoom · Swipe to turn · ‹ › for 1 page",
    scoreSelectLabel: ({ n }) => `Scores (${n})`,
    scoreLocalGroup: "Local Scores",
    scoreOpenPdf: "Open local PDF",
    scorePrevPage: "Previous page",
    scoreNextPage: "Next page",
    scoreZoom: "Score zoom",
    scoreZoomReset: "Fit page",
    scoreSpread1: "Single page",
    scoreSpread2: "Two pages",
    scoreBarRestore: "Show toolbar",
    scoreBarCollapse: "Hide toolbar",
    scoreClose: "Close score",
    pedalAria: "Sustain Pedal",
    pedalLockTitle: "Hold Pedal",
    jukeboxTitle: "Repertoire",
    jukeboxFiltersAria: "Filter repertoire",
    jukeboxImportPack: "+ Pack",
    jukeboxImportPackTitle: "Import .jfpack.json pack or save .mid",
    jukeboxImportMidi: "+ MIDI",
    jukeboxImportMidiTitle: "Play a local .mid file",
    transportPause: "Pause",
    transportResume: "Resume",
    transportSeek: "Seek",
    transportTempo: "Tempo",
    playBadge: "▶ Play",
    stopBadge: "■ Stop",
    playVerb: "Play",
    stopVerb: "Stop",
    similarBtn: "Similar",
    similarNext: "Similar ›",
    similarMore: "More",
    similarBack: "← Back",
    similarHeading: ({ title }) => `Similar to ${title}`,
    similarToggleAria: ({ name }) => `Pieces similar to ${name}`,
    similarPivotAria: ({ name }) => `Find pieces similar to ${name}`,
    loadMoreTracks: ({ n }) => `Show more (${n} left)`,
    packMeta: ({ name, n }) => `${name} · ${n} tracks (local)`,
    packRemove: "Remove",
    toastDemoPlaying: ({ name }) => `Playing: ${name}`,
    toastSamplesReady: ({ pp, mf, ff }) => `🎹 Steinway samples ready (pp ${pp} · mf ${mf} · ff ${ff})`,
    toastPackRemoved: ({ name }) => `Removed pack: ${name}`,
    toastPackImported: ({ summary }) => `Imported: ${summary}`,
    toastPackError: ({ msg }) => `Import failed: ${msg}`,
    toastPackCount: ({ name, n }) => `${name} (${n})`,
    toastFavoritesAdded: ({ n }) => `Saved +${n} MIDI`,
    toastPackPickHint: "Select a .jfpack.json or .mid file",
    toastMidiError: ({ msg }) => `MIDI parse failed: ${msg}`,
    toastExportMid: ({ fn }) => `Exported MIDI: ${fn}`,
    toastExportPdf: ({ fn }) => `Exported PDF: ${fn}`,
    toastExportPdfError: ({ msg }) => `PDF export failed: ${msg}`,
    toastPdfEngineMissing: "PDF engine not ready",
    toastPdfError: ({ msg }) => `PDF load failed: ${msg}`,
    demoLabel: "Demo",
    playingLabel: "Playing",
  },
};

const STYLE_LABELS = {
  zh: {
    featured: "精选",
    impressionist: "印象派",
    romantic: "浪漫派",
    virtuoso: "炫技",
    late_romantic: "晚期浪漫",
    classical: "古典派",
    baroque: "巴洛克",
    all: "全部",
    "pack:local_favorites": "本地收藏",
  },
  ja: {
    featured: "定番",
    impressionist: "印象派",
    romantic: "ロマン派",
    virtuoso: "超絶技巧",
    late_romantic: "後期ロマン",
    classical: "古典派",
    baroque: "バロック",
    all: "すべて",
    "pack:local_favorites": "マイ保存",
  },
  en: {
    featured: "Featured",
    impressionist: "Impressionist",
    romantic: "Romantic",
    virtuoso: "Virtuoso",
    late_romantic: "Late Romantic",
    classical: "Classical",
    baroque: "Baroque",
    all: "All",
    "pack:local_favorites": "Saved",
  },
};

const STYLE_NAME_MAP = {
  印象派: { ja: "印象派", en: "Impressionist" },
  浪漫派: { ja: "ロマン派", en: "Romantic" },
  炫技浪漫: { ja: "超絶技巧", en: "Virtuoso" },
  晚期浪漫: { ja: "後期ロマン", en: "Late Romantic" },
  古典派: { ja: "古典派", en: "Classical" },
  巴洛克: { ja: "バロック", en: "Baroque" },
};

const MOOD_LABELS = {
  典雅: { ja: "端正", en: "Elegant" },
  追忆: { ja: "郷愁", en: "Nostalgic" },
  水景: { ja: "水景", en: "Water" },
  梦幻: { ja: "幻想", en: "Dreamy" },
  诗意: { ja: "詩情", en: "Poetic" },
  叙事: { ja: "叙事", en: "Narrative" },
  激昂: { ja: "情熱", en: "Passionate" },
  歌唱: { ja: "抒情", en: "Lyrical" },
  风暴: { ja: "嵐", en: "Stormy" },
  灵动: { ja: "軽快", en: "Nimble" },
  辉煌: { ja: "華麗", en: "Brilliant" },
  温柔: { ja: "穏やか", en: "Tender" },
  明快: { ja: "明快", en: "Bright" },
  宁静: { ja: "静謐", en: "Serene" },
  流动: { ja: "流麗", en: "Flowing" },
  舞曲: { ja: "舞曲", en: "Dance" },
  炽烈: { ja: "熾烈", en: "Fiery" },
  戏剧: { ja: "劇的", en: "Dramatic" },
  庄重: { ja: "荘重", en: "Solemn" },
  沉思: { ja: "瞑想", en: "Reflective" },
};

const DEMO_TITLES = {
  ja: {
    ravel_pavane: "ラヴェル · 亡き王女のためのパヴァーヌ",
    ravel_ondine: "ラヴェル · オンディーヌ",
    debussy_reflets: "ドビュッシー · 水の反映",
    chopin_ballade_1: "ショパン · バラード第1番 Op.23",
    chopin_barcarolle: "ショパン · 舟歌 Op.60",
    chopin_op10_12: "ショパン · 革命のエチュード Op.10-12",
    liszt_campanella: "リスト · ラ・カンパネラ",
    rach_op23_4: "ラフマニノフ · 前奏曲 Op.23-4",
    beethoven_op13_2: "ベートーヴェン · 悲愴 第2楽章",
    beethoven_op27_3: "ベートーヴェン · 月光 第3楽章",
    schubert_op90_3: "シューベルト · 即興曲 Op.90-3",
    mozart_k331_3: "モーツァルト · トルコ行進曲 K.331",
    bach_bwv846: "バッハ · 平均律第1巻 第1番 前奏曲",
    ravel_barque: "ラヴェル · 海原の小舟",
    ravel_alborada: "ラヴェル · 道化師の朝の歌",
    debussy_pour_le_piano_1: "ドビュッシー · ピアノのために 前奏曲",
    chopin_ballade_4: "ショパン · バラード第4番 Op.52",
    chopin_berceuse: "ショパン · 子守歌 Op.57",
    chopin_op10_3: "ショパン · 別れの曲 Op.10-3",
    schubert_op90_4: "シューベルト · 即興曲 Op.90-4",
    schumann_arabeske: "シューマン · アラベスク Op.18",
    brahms_op118_2: "ブラームス · 間奏曲 Op.118-2",
    chopin_op25_11: "ショパン · 木枯らし Op.25-11",
    chopin_polonaise_53: "ショパン · 英雄ポロネーズ Op.53",
    liszt_gondoliera: "リスト · ゴンドラを漕ぐ女",
    liszt_s145_2: "リスト · 小人の踊り S.145-2",
    liszt_mephisto: "リスト · メフィスト・ワルツ第1番",
    rach_op23_6: "ラフマニノフ · 前奏曲 Op.23-6",
    rach_op32_5: "ラフマニノフ · 前奏曲 Op.32-5",
    scriabin_op8_11: "スクリャービン · 練習曲 Op.8-11",
    glinka_lark: "グリンカ＝バラキレフ · ひばり",
    beethoven_op13_3: "ベートーヴェン · 悲愴 第3楽章",
    beethoven_op31_2_3: "ベートーヴェン · テンペスト 第3楽章",
    mozart_k475: "モーツァルト · 幻想曲 ハ短調 K.475",
    haydn_hob49_1: "ハイドン · ソナタ Hob.XVI:49 第1楽章",
    bach_bwv846_fugue: "バッハ · 平均律第1巻 第1番 フーガ",
    bach_italian: "バッハ · イタリア協奏曲 BWV 971",
  },
  en: {
    ravel_pavane: "Ravel · Pavane for a Dead Princess",
    ravel_ondine: "Ravel · Ondine",
    debussy_reflets: "Debussy · Reflets dans l'eau",
    chopin_ballade_1: "Chopin · Ballade No. 1, Op. 23",
    chopin_barcarolle: "Chopin · Barcarolle, Op. 60",
    chopin_op10_12: "Chopin · Revolutionary Etude, Op. 10/12",
    liszt_campanella: "Liszt · La Campanella",
    rach_op23_4: "Rachmaninoff · Prelude, Op. 23/4",
    beethoven_op13_2: "Beethoven · Pathétique, II",
    beethoven_op27_3: "Beethoven · Moonlight, III",
    schubert_op90_3: "Schubert · Impromptu, Op. 90/3",
    mozart_k331_3: "Mozart · Turkish March, K. 331",
    bach_bwv846: "Bach · WTC I Prelude in C, BWV 846",
    ravel_barque: "Ravel · Une barque sur l'océan",
    ravel_alborada: "Ravel · Alborada del gracioso",
    debussy_pour_le_piano_1: "Debussy · Pour le piano, Prélude",
    chopin_ballade_4: "Chopin · Ballade No. 4, Op. 52",
    chopin_berceuse: "Chopin · Berceuse, Op. 57",
    chopin_op10_3: "Chopin · Tristesse Etude, Op. 10/3",
    schubert_op90_4: "Schubert · Impromptu, Op. 90/4",
    schumann_arabeske: "Schumann · Arabeske, Op. 18",
    brahms_op118_2: "Brahms · Intermezzo, Op. 118/2",
    chopin_op25_11: "Chopin · Winter Wind, Op. 25/11",
    chopin_polonaise_53: "Chopin · Heroic Polonaise, Op. 53",
    liszt_gondoliera: "Liszt · Gondoliera",
    liszt_s145_2: "Liszt · Gnomenreigen, S. 145/2",
    liszt_mephisto: "Liszt · Mephisto Waltz No. 1",
    rach_op23_6: "Rachmaninoff · Prelude, Op. 23/6",
    rach_op32_5: "Rachmaninoff · Prelude, Op. 32/5",
    scriabin_op8_11: "Scriabin · Etude, Op. 8/11",
    glinka_lark: "Glinka / Balakirev · The Lark",
    beethoven_op13_3: "Beethoven · Pathétique, III",
    beethoven_op31_2_3: "Beethoven · Tempest, III",
    mozart_k475: "Mozart · Fantasia in C minor, K. 475",
    haydn_hob49_1: "Haydn · Sonata Hob. XVI:49, I",
    bach_bwv846_fugue: "Bach · WTC I Fugue in C, BWV 846",
    bach_italian: "Bach · Italian Concerto, BWV 971",
  },
};

export function createI18n(initialLang = "zh") {
  let lang = normalizeLang(initialLang) ?? "zh";
  const listeners = new Set();

  function getLang() {
    return lang;
  }

  function setLang(next) {
    const normalized = normalizeLang(next);
    if (!normalized || normalized === lang) return lang;
    lang = normalized;
    for (const fn of listeners) fn(lang);
    return lang;
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function t(key, params) {
    const dict = MESSAGES[lang] ?? MESSAGES.zh;
    const entry = dict[key] ?? MESSAGES.zh[key];
    if (typeof entry === "function") return entry(params ?? {});
    return entry ?? key;
  }

  function styleLabel(styleId, fallback = "") {
    return STYLE_LABELS[lang]?.[styleId] ?? STYLE_NAME_MAP[fallback]?.[lang] ?? fallback;
  }

  function demoTitle(key, fallbackName = "") {
    return DEMO_TITLES[lang]?.[key] ?? fallbackName;
  }

  function demoReason(reason) {
    if (lang === "zh" || !reason) return reason;
    if (reason === "同作曲家·同体裁") return lang === "ja" ? "同作曲家・同形式" : "Same composer & form";
    if (reason === "同作曲家") return lang === "ja" ? "同作曲家" : "Same composer";
    if (reason === "同体裁") return lang === "ja" ? "同形式" : "Same form";
    if (reason.startsWith("同流派·")) {
      const s = reason.slice(4);
      const mapped = STYLE_NAME_MAP[s]?.[lang] ?? s;
      return lang === "ja" ? `同系・${mapped}` : mapped;
    }
    if (reason.startsWith("相近流派·") || reason.startsWith("相近·")) {
      const s = reason.split("·")[1] ?? "";
      const mapped = STYLE_NAME_MAP[s]?.[lang] ?? s;
      return lang === "ja" ? `近接・${mapped}` : `Near · ${mapped}`;
    }
    if (reason.startsWith("同气质·")) {
      const m = reason.slice(4);
      const mapped = MOOD_LABELS[m]?.[lang] ?? m;
      return lang === "ja" ? `雰囲気・${mapped}` : mapped;
    }
    return reason;
  }

  function midiStatus(payload) {
    if (!payload) return t("midiChecking");
    const { code, device, baseOctave, message } = payload;
    if (code === "unsupported") return t("midiUnsupported");
    if (code === "denied") return t("midiDenied");
    if (code === "connected") return t("midiConnected", { device: device || "USB MIDI" });
    if (code === "octave") return t("midiOctave", { base: baseOctave ?? 3 });
    if (code === "disconnected") return t("midiDisconnected");
    return message || t("midiDisconnected");
  }

  function applyDocument(root = document) {
    if (root.documentElement) root.documentElement.lang = HTML_LANG[lang] ?? "zh-CN";
    if ("title" in root) root.title = t("pageTitle");
    const desc = root.querySelector?.('meta[name="description"]');
    if (desc) desc.setAttribute("content", t("pageDesc"));
    for (const el of root.querySelectorAll("[data-i18n]")) {
      el.textContent = t(el.dataset.i18n);
    }
    for (const el of root.querySelectorAll("[data-i18n-label]")) {
      const text = t(el.dataset.i18nLabel);
      const firstChild = el.firstChild;
      if (firstChild?.nodeType === 3) firstChild.nodeValue = `${text} `;
      else if (el.lastChild?.nodeType === 3) el.lastChild.nodeValue = ` ${text}`;
      else el.append(document.createTextNode(` ${text}`));
    }
    for (const el of root.querySelectorAll("[data-i18n-title]")) {
      el.setAttribute("title", t(el.dataset.i18nTitle));
    }
    for (const el of root.querySelectorAll("[data-i18n-aria]")) {
      el.setAttribute("aria-label", t(el.dataset.i18nAria));
    }
  }

  return {
    getLang,
    setLang,
    subscribe,
    t,
    styleLabel,
    demoTitle,
    demoReason,
    midiStatus,
    applyDocument,
  };
}
