import {
  IconPlane, IconCar, IconFood, IconFuel, IconBox, IconTool, IconBolt, IconPercent, IconReceipt, IconDots, IconClock,
  IconTrend, IconRefund, IconBriefcase, IconWallet, IconBuilding, IconUsers, IconGift, IconIn, IconOut,
} from './Icons';

// Keyword → glyph. First match wins.
const RULES = [
  [/owner.*travel|flight|air|travel/i, IconPlane],
  [/transport|taxi|cab|vehicle|car/i, IconCar],
  [/salary|wage|payroll/i, IconWallet],
  [/staff|labour|labor|team/i, IconUsers],
  [/food|accommodation|hotel|meal/i, IconFood],
  [/fuel|petrol|diesel/i, IconFuel],
  [/material|supplies|stock/i, IconBox],
  [/subcontract|contractor/i, IconBriefcase],
  [/equipment|tool|machine/i, IconTool],
  [/rent|office/i, IconBuilding],
  [/utilit|internet|electric|power|phone/i, IconBolt],
  [/commission/i, IconPercent],
  [/tax|fee|gst/i, IconReceipt],
  [/project|payment|invoice/i, IconBriefcase],
  [/advance/i, IconClock],
  [/invest|capital/i, IconTrend],
  [/refund|return/i, IconRefund],
  [/service/i, IconTool],
  [/gift|bonus/i, IconGift],
];

export function categoryGlyph(name, type) {
  if (!name) return type === 'income' ? IconIn : type === 'expense' ? IconOut : IconDots;
  const r = RULES.find(([re]) => re.test(name));
  return r ? r[1] : IconDots;
}

/** Monochrome category tile — green tint for income, neutral gray for expense. */
export default function CategoryIcon({ name, type, size = '' }) {
  const G = categoryGlyph(name, type);
  return (
    <span className={`ico ${size} ${type === 'income' ? 'green' : ''}`}>
      <G />
    </span>
  );
}

/** Initials avatar for people / projects */
export function Initials({ name = '?', size = '', round = true, dark = false }) {
  const parts = String(name || '?').trim().split(/\s+/);
  const txt = ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
  return <span className={`ico ${size} ${round ? 'round' : ''} ${dark ? 'black' : ''}`}>{txt}</span>;
}
