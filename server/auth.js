const jwt = require('jsonwebtoken');
const { get } = require('./db');
const { effectivePerms } = require('./perms');

let secret = null;
const setSecret = (s) => {
  secret = s;
};

const sign = (user) => jwt.sign({ id: user.id }, secret, { expiresIn: '30d' });

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please log in' });
  try {
    const payload = jwt.verify(token, secret);
    const user = await get('SELECT id, name, username, role, active, permissions, project_ids, dashboard_widgets, staff_id FROM users WHERE id = ?', [payload.id]);
    if (!user || !user.active) return res.status(401).json({ error: 'Account disabled or removed' });
    if (user.staff_id && (await get('SELECT active FROM staff WHERE id = ?', [user.staff_id]))?.active === 0) {
      return res.status(401).json({ error: 'The staff member for this login is inactive' });
    }
    user.perms = effectivePerms(user);
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired, please log in again' });
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Only admins can do this' });
  next();
}

/* ----------------------------- staff app ----------------------------- */

const signStaff = (staff) => jwt.sign({ sid: staff.id, kind: 'staff' }, secret, { expiresIn: '60d' });

async function requireStaffAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please log in' });
  try {
    const payload = jwt.verify(token, secret);
    if (payload.kind !== 'staff' || !payload.sid) return res.status(401).json({ error: 'Not a staff session' });
    const staff = await get('SELECT * FROM staff WHERE id = ?', [payload.sid]);
    if (!staff || !staff.active) return res.status(401).json({ error: 'Account disabled or removed' });
    req.staff = staff;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired, please log in again' });
  }
}

module.exports = { setSecret, sign, requireAuth, requireAdmin, signStaff, requireStaffAuth };
