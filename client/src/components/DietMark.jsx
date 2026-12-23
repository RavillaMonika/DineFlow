export default function DietMark({ type, showLabel = true }) {
  const isVeg = type === 'Veg';
  const stroke = isVeg ? '#15803D' : '#991B1B';

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#52525B] whitespace-nowrap shrink-0">
      <svg
        width="13"
        height="13"
        viewBox="0 0 14 14"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="1" y="1" width="12" height="12" rx="2" stroke={stroke} strokeWidth="1.5" />
        {isVeg ? (
          <circle cx="7" cy="7" r="3" fill={stroke} />
        ) : (
          <path d="M7 4L10.2 9.5H3.8L7 4Z" fill={stroke} />
        )}
      </svg>
      {showLabel && <span>{isVeg ? 'Veg' : 'Non-Veg'}</span>}
    </span>
  );
}
