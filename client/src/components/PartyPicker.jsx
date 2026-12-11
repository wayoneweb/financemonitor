import { useState } from 'react';
import { PARTY_TYPES } from '../format';

/**
 * Pick an existing party, or switch to typing a new name (created on save).
 * value: { party_id, party_name, party_type }
 */
export default function PartyPicker({ parties, value, onChange, label = 'Party', defaultType = 'other', required = false }) {
  const [mode, setMode] = useState(value.party_name ? 'new' : 'pick');
  const toggle = () => {
    setMode(mode === 'pick' ? 'new' : 'pick');
    onChange({ party_id: '', party_name: '', party_type: defaultType });
  };

  return (
    <div className="field">
      <div className="row between" style={{ marginBottom: 6 }}>
        <label style={{ margin: 0 }}>
          {label} {required && <span className="req">*</span>}
        </label>
        <button type="button" className="link" style={{ fontSize: 12 }} onClick={toggle}>
          {mode === 'pick' ? '+ Add new' : 'Choose from list'}
        </button>
      </div>
      {mode === 'pick' ? (
        <select value={value.party_id || ''} onChange={(e) => onChange({ party_id: e.target.value, party_name: '', party_type: '' })}>
          <option value="">— Not specified —</option>
          {parties.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      ) : (
        <div className="frow">
          <input placeholder="New name" value={value.party_name || ''} onChange={(e) => onChange({ ...value, party_id: '', party_name: e.target.value })} autoFocus />
          <select value={value.party_type || defaultType} onChange={(e) => onChange({ ...value, party_type: e.target.value })}>
            {PARTY_TYPES.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
