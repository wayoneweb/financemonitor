/** Stock ledger helpers shared by purchases and goods invoices. */
const { run, get, all } = require('./db');

const round = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

/** Current stock on hand for one item. */
async function stockOf(itemId) {
  const r = await get('SELECT COALESCE(SUM(qty), 0) AS q FROM stock_movements WHERE item_id = ?', [itemId]);
  return round(r.q);
}

/**
 * Replace all movements for a document (idempotent).
 * lines: [{ item_id, qty (unsigned), rate }], direction: +1 purchase / -1 sale.
 */
async function setMovements({ refType, refId, type, date, direction, lines }) {
  await run('DELETE FROM stock_movements WHERE ref_type = ? AND ref_id = ?', [refType, refId]);
  for (const l of lines) {
    const itemId = parseInt(l.item_id, 10);
    if (!itemId || !(Number(l.qty) > 0)) continue;
    const item = await get('SELECT track_stock FROM items WHERE id = ?', [itemId]);
    if (!item || !item.track_stock) continue;
    await run('INSERT INTO stock_movements (item_id, date, qty, rate, type, ref_type, ref_id) VALUES (?,?,?,?,?,?,?)', [
      itemId,
      date,
      round(direction * Math.abs(Number(l.qty))),
      Number(l.rate) || 0,
      type,
      refType,
      refId,
    ]);
  }
}

async function clearMovements(refType, refId) {
  await run('DELETE FROM stock_movements WHERE ref_type = ? AND ref_id = ?', [refType, refId]);
}

/** Map of item_id -> current stock for a set of ids (one query). */
async function stockMap(itemIds = []) {
  if (!itemIds.length) return {};
  const rows = await all(
    `SELECT item_id, COALESCE(SUM(qty), 0) AS q FROM stock_movements WHERE item_id IN (${itemIds.map(() => '?').join(',')}) GROUP BY item_id`,
    itemIds
  );
  return Object.fromEntries(rows.map((r) => [r.item_id, round(r.q)]));
}

module.exports = { stockOf, stockMap, setMovements, clearMovements, round };
