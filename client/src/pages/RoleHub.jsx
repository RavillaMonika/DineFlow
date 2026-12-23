import { useState } from 'react';
import { QrCode, ChefHat, SlidersHorizontal, ArrowRight, UtensilsCrossed } from 'lucide-react';

const HERO_IMAGE = '/src/assets/images/dineflow_hero_table_1798040181532.jpg';

const DASHBOARDS = [
  {
    id: 'customer',
    name: 'Customer',
    subtitle: 'Digital Menu & Ordering',
    description: 'Browse dishes, order from your table, track live preparation, and pay securely.',
    cta: 'Open Customer',
    icon: QrCode,
  },
  {
    id: 'kitchen',
    name: 'Kitchen',
    subtitle: 'Live Order Management',
    description: 'Receive new orders instantly and update every dish from preparing to ready.',
    cta: 'Open Kitchen',
    icon: ChefHat,
  },
  {
    id: 'admin',
    name: 'Admin',
    subtitle: 'Restaurant Control Center',
    description: 'Manage orders, table QR codes, menus, payments, and performance reports.',
    cta: 'Open Admin',
    icon: SlidersHorizontal,
  },
];

export default function RoleHub({ onSelectRole }) {
  const [heroFailed, setHeroFailed] = useState(false);

  return (
    <div
      className="flex min-h-screen flex-col text-[#1C1917]"
      style={{
        backgroundColor: '#FAF8F4',
        backgroundImage:
          'radial-gradient(ellipse 75% 50% at 88% 4%, rgba(154, 52, 18, 0.055), transparent 65%)',
      }}
    >
      {/* Compact Navigation Bar */}
      <header className="border-b border-[#E8E2D8] bg-[#FAF8F4]/90 backdrop-blur-sm">
        <div className="mx-auto flex h-15 max-w-[1200px] items-center justify-between gap-8 px-6 sm:px-8">
          <div className="flex items-center gap-2.5 shrink-0">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="24" height="24" rx="7" fill="#1C1917" />
              <path
                d="M6.5 14.5C6.5 11.4624 8.96243 9 12 9C15.0376 9 17.5 11.4624 17.5 14.5"
                stroke="#FAF8F4"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <path d="M12 7.2V9" stroke="#D97757" strokeWidth="1.7" strokeLinecap="round" />
              <path d="M5.5 16.5H18.5" stroke="#FAF8F4" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <span className="font-display text-lg font-bold tracking-tight text-[#1C1917] whitespace-nowrap">
              DineFlow
            </span>
          </div>

          <nav aria-label="Dashboards" className="hidden sm:flex items-center gap-7 text-sm font-medium text-[#57534E]">
            {DASHBOARDS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectRole(item.id)}
                className="transition-colors duration-200 hover:text-[#9A3412] whitespace-nowrap shrink-0"
              >
                {item.name}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* Main Content — Fitted neatly inside a standard laptop viewport */}
      <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col justify-center px-6 py-8 sm:px-8 lg:py-10">
        {/* Hero Split */}
        <section className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-6">
            <p className="text-[11px] font-semibold tracking-[0.18em] text-[#9A3412]">
              RESTAURANT MANAGEMENT SYSTEM
            </p>
            <h1 className="mt-3 font-display text-[clamp(2.25rem,3.8vw,3.35rem)] font-bold leading-[1.08] tracking-[-0.03em] text-[#1C1917] [text-wrap:balance]">
              Every Order. One Seamless Flow.
            </h1>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#57534E] sm:text-base">
              A smarter way to connect customers, kitchen, and restaurant management.
            </p>
            <div className="mt-6 h-px w-16 bg-[#C27D5E]/60" aria-hidden="true" />
          </div>

          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-2xl border border-[#E8E2D8] bg-[#EFEAE1] shadow-[0_24px_48px_-28px_rgba(28,25,23,0.28)]">
              {!heroFailed ? (
                <img
                  src={HERO_IMAGE}
                  alt="Calm contemporary dining table prepared with stoneware plates and warm terracotta ceramics"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroFailed(true)}
                  className="aspect-[16/9] w-full object-cover object-center lg:h-[250px] xl:h-[275px]"
                />
              ) : (
                <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-2 bg-[#F2ECE3] text-[#78716C] lg:h-[250px] xl:h-[275px]">
                  <UtensilsCrossed className="h-7 w-7 text-[#9A3412]/70" strokeWidth={1.6} />
                  <span className="font-display text-sm font-medium text-[#57534E]">
                    DineFlow Dining Experience
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Three Balanced Dashboard Cards */}
        <section
          aria-label="Choose a dashboard"
          className="mt-8 grid grid-cols-1 items-stretch gap-5 md:grid-cols-3 lg:mt-10 lg:gap-6"
        >
          {DASHBOARDS.map((card) => {
            const Icon = card.icon;
            return (
              <article
                key={card.id}
                className="group flex flex-col justify-between rounded-2xl border border-[#E8E2D8] bg-white p-6 shadow-[0_4px_18px_-12px_rgba(28,25,23,0.12)] transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-1 hover:border-[#C27D5E] hover:shadow-[0_18px_36px_-18px_rgba(28,25,23,0.18)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="font-display text-xl font-bold tracking-tight text-[#1C1917]">
                        {card.name}
                      </h2>
                      <p className="mt-0.5 text-xs font-medium text-[#9A3412]">
                        {card.subtitle}
                      </p>
                    </div>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F8F1EA] text-[#9A3412] transition-colors duration-200 group-hover:bg-[#9A3412] group-hover:text-white">
                      <Icon className="h-5 w-5" strokeWidth={1.75} />
                    </div>
                  </div>

                  <p className="mt-4 line-clamp-2 text-sm leading-relaxed text-[#57534E]">
                    {card.description}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectRole(card.id)}
                  className="mt-6 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#1C1917] px-4 py-2.5 text-xs font-medium text-[#FAF8F4] transition-colors duration-200 hover:bg-[#9A3412] whitespace-nowrap"
                >
                  {card.cta}
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                </button>
              </article>
            );
          })}
        </section>
      </main>

      {/* Elegant Minimal Footer */}
      <footer className="border-t border-[#E8E2D8]">
        <div className="mx-auto flex max-w-[1200px] items-center justify-center px-6 py-4 text-xs font-medium tracking-wide text-[#78716C] sm:px-8">
          DineFlow | Smart Dining Experience
        </div>
      </footer>
    </div>
  );
}
