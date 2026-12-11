import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { fmtDate } from '../format';
import CategoryIcon from './CategoryIcon';

export default function TxItem({ tx, showDate = true }) {
  const nav = useNavigate();
  const { money } = useApp();
  const inc = tx.type === 'income';
  const title = tx.description || tx.category_name || (inc ? 'Income' : 'Expense');
  const sub = [tx.description ? tx.category_name : null, tx.party_name, tx.project_name].filter(Boolean).join(' · ');
  return (
    <button className="li" onClick={() => nav(`/transactions/${tx.id}`)}>
      <CategoryIcon name={tx.category_name} type={tx.type} />
      <div className="grow">
        <div className="li-t ellipsis">{title}</div>
        <div className="li-s ellipsis">{sub || (inc ? 'Money in' : 'Money out')}</div>
      </div>
      <div className="right">
        <div className={`li-amt ${inc ? 'in' : ''}`}>
          {inc ? '+' : '−'}
          {money(tx.amount)}
        </div>
        {showDate && <div className="li-s">{fmtDate(tx.date, true)}</div>}
      </div>
    </button>
  );
}
