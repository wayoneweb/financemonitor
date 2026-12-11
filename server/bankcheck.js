/**
 * One rule for "which account did the money go through?", used by every money path.
 *   bank / UPI / cheque / card  -> an active bank account is required
 *   cash                         -> no account (cash in hand)
 * A project-owned account only serves its own project; project-limited users cannot use WayOne master accounts.
 */
const { get } = require('./db');

const ACCOUNT_MODES = ['bank', 'upi', 'cheque', 'card'];

module.exports = function makeAccountCheck(h) {
  const { bad, idOrNull } = h;

  /**
   * Returns the account id to store (or null for cash). Throws a 400 when the choice is not allowed.
   * direction: 'in' (money received) or 'out' (money paid) - only changes the wording of the message.
   */
  return async function checkAccount({ mode, accountId, projectId = null, scope = null, direction = 'out' }) {
    if (!ACCOUNT_MODES.includes(mode)) return null;
    const id = idOrNull(accountId);
    const verb = direction === 'in' ? 'received into' : 'paid from';
    if (!id) throw bad(`Choose the bank account the money was ${verb}`);
    const acc = await get('SELECT owner, project_id, active FROM bank_accounts WHERE id = ?', [id]);
    if (!acc) throw bad('Selected bank account no longer exists');
    if (!acc.active) throw bad('That bank account is switched off. Choose another account');
    if (acc.owner === 'project' && acc.project_id !== (idOrNull(projectId) || null)) {
      throw bad('That account belongs to a different project. Choose an account of this project or a WayOne account');
    }
    if (acc.owner === 'company' && scope) throw bad('Project users cannot use WayOne master accounts');
    return id;
  };
};

module.exports.ACCOUNT_MODES = ACCOUNT_MODES;
