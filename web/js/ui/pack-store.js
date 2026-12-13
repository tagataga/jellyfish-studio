/**
 * Jellyfish Studio · 本地曲库扩展包浏览器存储（IndexedDB + 内存降级）
 * 仅处理本地文件读取与设备本地持久化，零网络请求、零外部依赖。
 */
import {
  LOCAL_FAVORITES_PACK_ID,
  appendMidiToFavoritesPack,
  parseRepertoirePack,
} from "../core/repertoire-packs.js";

const DB_NAME = "jellyfish-repertoire-packs";
const DB_VERSION = 1;
const STORE_NAME = "packs";
const MAX_PACK_BYTES = 15 * 1024 * 1024;
const MAX_MIDI_BYTES = 2 * 1024 * 1024;

function openDb(idb) {
  return new Promise((resolve, reject) => {
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "packId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB 打开失败"));
  });
}

function runTx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);
    const req = fn(store);
    let result;
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || new Error("IndexedDB 写入失败"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB 事务中止"));
  });
}

export function createPackStore(idb = globalThis.indexedDB) {
  const memory = new Map();
  let dbPromise = null;

  async function getDb() {
    if (!idb) return null;
    if (!dbPromise) {
      dbPromise = openDb(idb).catch(() => null);
    }
    return dbPromise;
  }

  async function loadPacks() {
    const db = await getDb();
    let rows;
    if (db) {
      try {
        rows = await runTx(db, "readonly", store => store.getAll());
      } catch {
        rows = [...memory.values()];
      }
    } else {
      rows = [...memory.values()];
    }
    const valid = [];
    for (const row of rows || []) {
      try {
        const pack = parseRepertoirePack(row);
        memory.set(pack.packId, pack);
        valid.push(pack);
      } catch {
        // 跳过历史损坏记录，保证主曲库始终可用
      }
    }
    return valid;
  }

  async function savePack(rawPack) {
    const pack = parseRepertoirePack(rawPack);
    memory.set(pack.packId, pack);
    const db = await getDb();
    if (db) {
      await runTx(db, "readwrite", store => store.put(pack));
    }
    return pack;
  }

  async function deletePack(packId) {
    memory.delete(packId);
    const db = await getDb();
    if (db) {
      await runTx(db, "readwrite", store => store.delete(packId));
    }
  }

  async function importPackFile(file) {
    if (!file) throw new Error("未选择扩展包文件");
    if (file.size > MAX_PACK_BYTES) throw new Error("扩展包体积超过 15 MB 上限");
    const text = await file.text();
    const pack = parseRepertoirePack(text);
    return savePack(pack);
  }

  async function importMidiFilesToFavorites(files) {
    const list = Array.from(files || []);
    if (!list.length) throw new Error("未选择 MIDI 文件");
    const existingList = await loadPacks();
    let current = existingList.find(p => p.packId === LOCAL_FAVORITES_PACK_ID) ?? null;
    for (const file of list) {
      if (file.size > MAX_MIDI_BYTES) throw new Error(`文件「${file.name}」超过 2 MB 上限`);
      const buf = await file.arrayBuffer();
      current = appendMidiToFavoritesPack(current, { filename: file.name, midiBytes: new Uint8Array(buf) });
    }
    const saved = await savePack(current);
    return { pack: saved, added: list.length };
  }

  return {
    loadPacks,
    savePack,
    deletePack,
    importPackFile,
    importMidiFilesToFavorites,
  };
}
