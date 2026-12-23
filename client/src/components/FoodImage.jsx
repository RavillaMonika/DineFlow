import { useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';

const CATEGORY_TINTS = {
  Soups: { bg: 'bg-[#F0EFEA]', accent: 'text-[#5C5346]' },
  Starters: { bg: 'bg-[#F4F1EA]', accent: 'text-[#6B5B45]' },
  Chinese: { bg: 'bg-[#ECEFF1]', accent: 'text-[#455A64]' },
  'Indian Main Course': { bg: 'bg-[#F3EFE9]', accent: 'text-[#6D4C41]' },
  'Biryani and Rice': { bg: 'bg-[#F5F1E6]', accent: 'text-[#795548]' },
  Momos: { bg: 'bg-[#EEF1EE]', accent: 'text-[#4A5D4E]' },
  'Indian Breads': { bg: 'bg-[#F4F2EC]', accent: 'text-[#6E5C48]' },
  Desserts: { bg: 'bg-[#F5EEF0]', accent: 'text-[#6E4A52]' },
  Beverages: { bg: 'bg-[#EDF2F1]', accent: 'text-[#3F5D59]' },
};

function getInitials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

export default function FoodImage({
  src,
  alt,
  category = '',
  className = '',
  compact = false,
}) {
  const [failed, setFailed] = useState(false);
  const hasPhoto = Boolean(src) && !failed;
  const tint = CATEGORY_TINTS[category] || { bg: 'bg-[#EFEFEB]', accent: 'text-[#52525B]' };

  if (hasPhoto) {
    return (
      <div className={`relative overflow-hidden bg-[#EFEFEB] ${className}`}>
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative flex flex-col items-center justify-center overflow-hidden ${tint.bg} ${tint.accent} ${className}`}
      role="img"
      aria-label={`${alt} — dish photo pending`}
    >
      {compact ? (
        <span className="font-display text-xs font-semibold tracking-tight opacity-80">
          {getInitials(alt)}
        </span>
      ) : (
        <div className="flex flex-col items-center gap-1.5 px-4 text-center">
          <UtensilsCrossed className="h-5 w-5 opacity-45" strokeWidth={1.6} />
          <span className="font-display text-sm font-semibold tracking-tight text-[#27272A]">
            {alt}
          </span>
          <span className="text-[11px] text-[#71717A]">
            {category ? `${category} · Photo pending` : 'Photo pending'}
          </span>
        </div>
      )}
    </div>
  );
}
