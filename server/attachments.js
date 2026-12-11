/** Attachments: bills, receipts, photos and documents linked to transactions, purchases, staff, invoices and job cards. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { run, get, all, DATA_DIR } = require('./db');

const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

module.exports = function attachAttachments(router, h) {
  const { wrap, HttpError, bad, str, idOrNull } = h;
  const MAX_BYTES = 10 * 1024 * 1024;
  const KINDS = {
    transaction: { table: 'transactions', perm: 'entries' },
    purchase: { table: 'purchases', perm: 'purchases' },
    staff: { table: 'staff', perm: 'staff' },
    invoice: { table: 'invoices', perm: 'invoices' },
    job_card: { table: 'job_cards', perm: 'jobcards' },
    asset: { table: 'assets', perm: 'assets' },
    locker: { table: 'locker_docs', perm: 'settings' }, // document locker: licences, certificates, subscriptions
  };
  // allowed file types by extension -> mime
  const TYPES = {
    pdf: 'application/pdf',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', gif: 'image/gif',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    csv: 'text/csv', txt: 'text/plain',
  };
  const isImage = (mime) => mime.startsWith('image/');

  const kindOf = (k) => {
    const def = KINDS[k];
    if (!def) throw bad('Unknown attachment type');
    return def;
  };

  // the portal guard checks module access by path; attachments add their own module check per entity
  function canUse(req, perm) {
    return req.user.role === 'admin' || (req.user.perms || []).includes(perm);
  }

  router.get(
    '/attachments',
    wrap(async (req, res) => {
      const def = kindOf(req.query.entity_type);
      if (!canUse(req, def.perm)) throw new HttpError(403, 'You do not have access to this section');
      const id = idOrNull(req.query.entity_id);
      if (!id) throw bad('Missing record');
      const rows = await all(
        `SELECT a.id, a.filename, a.mime, a.size, a.note, a.tag, a.expires_on, a.created_at, u.name AS uploaded_by
         FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by
         WHERE a.entity_type = ? AND a.entity_id = ? ORDER BY a.created_at DESC, a.id DESC`,
        [req.query.entity_type, id]
      );
      res.json({ items: rows.map((r) => ({ ...r, is_image: isImage(r.mime) })) });
    })
  );

  router.post(
    '/attachments',
    wrap(async (req, res) => {
      const b = req.body || {};
      const def = kindOf(b.entity_type);
      if (!canUse(req, def.perm)) throw new HttpError(403, 'You do not have access to this section');
      const entityId = idOrNull(b.entity_id);
      if (!entityId || !(await get(`SELECT id FROM ${def.table} WHERE id = ?`, [entityId]))) throw bad('That record no longer exists — save it first');

      const filename = String(b.filename || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 180);
      const ext = (filename.split('.').pop() || '').toLowerCase();
      const mime = TYPES[ext];
      if (!mime) throw bad('File type not allowed. Use photos (JPG, PNG, HEIC), PDF, Word, Excel, CSV or text.');
      if (!b.data) throw bad('No file received');
      const buf = Buffer.from(String(b.data), 'base64');
      if (!buf.length) throw bad('The file is empty');
      if (buf.length > MAX_BYTES) throw bad('File is larger than 10 MB. Reduce the photo size and try again.');

      const stored = crypto.randomBytes(16).toString('hex') + '.' + ext;
      fs.writeFileSync(path.join(UPLOAD_DIR, stored), buf);
      let expires = str(b.expires_on);
      if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) throw bad('Expiry date must be a date');
      // job card photos: ID proof and device photo are tagged so the job card can show them separately
      const tag = b.entity_type === 'job_card' && ['id_proof', 'device_photo'].includes(b.tag) ? b.tag : null;
      const r = await run(
        'INSERT INTO attachments (entity_type, entity_id, filename, stored_name, mime, size, note, expires_on, uploaded_by, tag) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [b.entity_type, entityId, filename, stored, mime, buf.length, str(b.note), expires, req.user.id, tag]
      );
      res.status(201).json({ id: r.id });
    })
  );

  router.get(
    '/attachments/:id/file',
    wrap(async (req, res) => {
      const a = await get('SELECT * FROM attachments WHERE id = ?', [idOrNull(req.params.id)]);
      if (!a) throw new HttpError(404, 'File not found');
      const def = kindOf(a.entity_type);
      if (!canUse(req, def.perm)) throw new HttpError(403, 'You do not have access to this section');
      const full = path.join(UPLOAD_DIR, path.basename(a.stored_name));
      if (!fs.existsSync(full)) throw new HttpError(404, 'File is missing from storage');
      res.setHeader('Content-Type', a.mime);
      res.setHeader('Content-Disposition', `${isImage(a.mime) || a.mime === 'application/pdf' ? 'inline' : 'attachment'}; filename="${a.filename.replace(/"/g, '')}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(full);
    })
  );

  router.delete(
    '/attachments/:id',
    wrap(async (req, res) => {
      const a = await get('SELECT * FROM attachments WHERE id = ?', [idOrNull(req.params.id)]);
      if (!a) throw new HttpError(404, 'File not found');
      const def = kindOf(a.entity_type);
      if (!canUse(req, def.perm)) throw new HttpError(403, 'You do not have access to this section');
      if (req.user.role !== 'admin' && a.uploaded_by !== req.user.id) throw new HttpError(403, 'Only an admin or the uploader can delete this file');
      await run('DELETE FROM attachments WHERE id = ?', [a.id]);
      const full = path.join(UPLOAD_DIR, path.basename(a.stored_name));
      fs.unlink(full, () => {});
      res.json({ ok: true });
    })
  );
};
