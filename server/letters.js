/**
 * Letters & certificates on WayOne letterhead: experience and conduct certificates for staff,
 * and general letters (government offices, banks, customers). Every letter gets a number
 * per financial year, e.g. WT/EXP/2026-27/001, and is kept so it can be reprinted.
 */
const { run, get, all } = require('./db');
const { requireAdmin } = require('./auth');

const KINDS = {
  experience: { code: 'EXP', label: 'Experience certificate', staff: true },
  conduct: { code: 'CON', label: 'Conduct certificate', staff: true },
  general: { code: 'LTR', label: 'Letter', staff: false },
};

const longDate = (ds) =>
  ds
    ? new Date(`${ds}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    : '';

const fyOf = (ds) => {
  const y = Number(ds.slice(0, 4));
  const start = Number(ds.slice(5, 7)) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};

module.exports = function attachLetters(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, date, oneOf, todayStr } = h;

  const companyName = async () => (await get("SELECT value FROM settings WHERE key = 'company_name'"))?.value || 'WayOne Technologies';

  // Standard wording for the staff certificates. Gender-neutral on purpose: the name is used instead of pronouns.
  function staffDraft(kind, s, toDate, company) {
    const joined = s.join_date ? `from ${longDate(s.join_date)} ` : '';
    const period = `${joined}to ${longDate(toDate)}`;
    if (kind === 'experience') {
      const project = s.project_name ? ` on the project “${s.project_name}”` : '';
      return {
        subject: 'Experience certificate',
        body:
          `This is to certify that ${s.name} was employed with ${company} as ${s.designation || 'staff'} ${period}${project}.\n\n` +
          `During this period, the work assigned to ${s.name} was carried out with sincerity and diligence, and the responsibilities given were handled to our full satisfaction.\n\n` +
          `We wish ${s.name} every success in future endeavours.`,
      };
    }
    return {
      subject: 'Conduct certificate',
      body:
        `This is to certify that ${s.name} worked with ${company} as ${s.designation || 'staff'} ${period}.\n\n` +
        `During this period, the conduct and behaviour of ${s.name} were found to be good and satisfactory. ` +
        `${company} has no objection to ${s.name} taking up future employment.`,
    };
  }

  // Draft text for a letter, based on the kind and (for staff letters) the staff member
  router.get(
    '/letters/draft',
    wrap(async (req, res) => {
      const kind = oneOf(req.query.kind, Object.keys(KINDS), 'letter type');
      const company = await companyName();
      if (!KINDS[kind].staff) return res.json({ subject: '', body: '', company });
      const id = idOrNull(req.query.staff_id);
      const s = id && (await get('SELECT s.*, pr.name AS project_name FROM staff s LEFT JOIN projects pr ON pr.id = s.project_id WHERE s.id = ?', [id]));
      if (!s) throw bad('Choose a staff member first');
      const toDate = date(req.query.to_date, 'Last working day', false) || todayStr();
      res.json({ ...staffDraft(kind, s, toDate, company), staff: { id: s.id, name: s.name, designation: s.designation, join_date: s.join_date, project_name: s.project_name }, company });
    })
  );

  router.get(
    '/letters',
    wrap(async (req, res) => {
      const rows = await all(
        `SELECT l.id, l.number, l.kind, l.subject, l.recipient, l.issued_on, l.letterhead, l.created_at, s.name AS staff_name
         FROM letters l LEFT JOIN staff s ON s.id = l.staff_id
         ${KINDS[req.query.kind] ? 'WHERE l.kind = ?' : ''} ORDER BY l.issued_on DESC, l.id DESC LIMIT 300`,
        KINDS[req.query.kind] ? [req.query.kind] : []
      );
      res.json({ items: rows.map((r) => ({ ...r, kind_label: KINDS[r.kind]?.label || r.kind })) });
    })
  );

  router.get(
    '/letters/:id',
    wrap(async (req, res) => {
      const l = await get(
        `SELECT l.*, s.name AS staff_name, s.designation AS staff_designation FROM letters l LEFT JOIN staff s ON s.id = l.staff_id WHERE l.id = ?`,
        [idOrNull(req.params.id)]
      );
      if (!l) throw new HttpError(404, 'Letter not found');
      const company = {
        name: await companyName(),
        address: (await get("SELECT value FROM settings WHERE key = 'company_address'"))?.value || '',
        phone: (await get("SELECT value FROM settings WHERE key = 'company_phone'"))?.value || '',
        email: (await get("SELECT value FROM settings WHERE key = 'company_email'"))?.value || '',
        gstin: (await get("SELECT value FROM settings WHERE key = 'company_gstin'"))?.value || '',
      };
      res.json({ ...l, kind_label: KINDS[l.kind]?.label || l.kind, company });
    })
  );

  router.post(
    '/letters',
    wrap(async (req, res) => {
      const b = req.body || {};
      const kind = oneOf(b.kind, Object.keys(KINDS), 'letter type');
      const subject = str(b.subject);
      const body = String(b.body || '').trim();
      if (!subject) throw bad('Subject is required');
      if (!body) throw bad('The letter text is empty');
      let staffId = null;
      if (KINDS[kind].staff) {
        staffId = idOrNull(b.staff_id);
        if (!staffId || !(await get('SELECT id FROM staff WHERE id = ?', [staffId]))) throw bad('Choose the staff member for this certificate');
      }
      const issued = date(b.issued_on, 'Date', false) || todayStr();
      const fy = fyOf(issued);
      const prefix = `WT/${KINDS[kind].code}/${fy}/`;
      // next number = highest existing number in this series + 1 (safe even after a delete)
      const existing = await all('SELECT number FROM letters WHERE number LIKE ?', [`${prefix}%`]);
      const seq = existing.reduce((m, r) => Math.max(m, Number(r.number.slice(prefix.length)) || 0), 0) + 1;
      const number = `${prefix}${String(seq).padStart(3, '0')}`;
      const r = await run(
        `INSERT INTO letters (number, kind, staff_id, recipient, subject, body, letterhead, signatory, signatory_title, issued_on, created_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [number, kind, staffId, str(b.recipient), subject, body, b.letterhead === false || b.letterhead === 0 ? 0 : 1, str(b.signatory), str(b.signatory_title), issued, req.user.id]
      );
      res.status(201).json({ id: r.id, number });
    })
  );

  // letters are records: only an admin may delete one
  router.delete(
    '/letters/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const r = await run('DELETE FROM letters WHERE id = ?', [idOrNull(req.params.id)]);
      if (!r.changes) throw new HttpError(404, 'Letter not found');
      res.json({ ok: true });
    })
  );
};
