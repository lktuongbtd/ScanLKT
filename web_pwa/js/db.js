// Lưu trữ tài liệu ngay trên máy (IndexedDB). Không gửi dữ liệu đi đâu cả.
const DB_NAME = 'scan-van-phong';
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('docs', { keyPath: 'id' });
      const pages = db.createObjectStore('pages', { keyPath: 'id' });
      pages.createIndex('docId', 'docId');
      db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    Promise.resolve(fn(t)).then((r) => { result = r; }, reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Giao dịch bị huỷ'));
  });
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export async function listDocs() {
  const docs = await tx(['docs'], 'readonly', (t) => wrap(t.objectStore('docs').getAll()));
  return docs.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const getDoc = (id) => tx(['docs'], 'readonly', (t) => wrap(t.objectStore('docs').get(id)));
export const putDoc = (doc) => tx(['docs'], 'readwrite', (t) => { t.objectStore('docs').put(doc); });
export const getPage = (id) => tx(['pages'], 'readonly', (t) => wrap(t.objectStore('pages').get(id)));
export const putPage = (page) => tx(['pages'], 'readwrite', (t) => { t.objectStore('pages').put(page); });

export async function getPages(doc) {
  const pages = await tx(['pages'], 'readonly', (t) =>
    Promise.all(doc.pageIds.map((id) => wrap(t.objectStore('pages').get(id)))));
  return pages.filter(Boolean);
}

export async function deleteDoc(doc) {
  await tx(['docs', 'pages'], 'readwrite', (t) => {
    for (const id of doc.pageIds) t.objectStore('pages').delete(id);
    t.objectStore('docs').delete(doc.id);
  });
}

export async function deletePage(doc, pageId) {
  doc.pageIds = doc.pageIds.filter((id) => id !== pageId);
  doc.updatedAt = Date.now();
  await tx(['docs', 'pages'], 'readwrite', (t) => {
    t.objectStore('pages').delete(pageId);
    t.objectStore('docs').put(doc);
  });
}

/** Gộp các tài liệu theo thứ tự cho trước vào tài liệu đầu tiên. */
export async function mergeDocs(docs) {
  const [first, ...rest] = docs;
  await tx(['docs', 'pages'], 'readwrite', async (t) => {
    const ps = t.objectStore('pages');
    for (const d of rest) {
      for (const id of d.pageIds) {
        const p = await wrap(ps.get(id));
        if (p) { p.docId = first.id; ps.put(p); }
      }
      first.pageIds.push(...d.pageIds);
      t.objectStore('docs').delete(d.id);
    }
    first.updatedAt = Date.now();
    t.objectStore('docs').put(first);
  });
  return first;
}

export const getSetting = (key) => tx(['kv'], 'readonly', (t) => wrap(t.objectStore('kv').get(key)));
export const setSetting = (key, value) => tx(['kv'], 'readwrite', (t) => { t.objectStore('kv').put(value, key); });
