import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronDown,
  Crown,
  Infinity as InfinityIcon,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  APP_IDENTITY,
  PREMIUM_COMPARISON_ROWS,
  PREMIUM_PLANS,
  type PremiumTierId,
} from '../shared/config';

interface PremiumPageProps {
  userEmail?: string | null;
  isUnlimitedAccount: boolean;
  onBackToChat: () => void;
}

const WAITLIST_STORAGE_KEY = 'funai_premium_waitlist_v1';

const PREMIUM_FAQS: ReadonlyArray<{ q: string; a: string }> = [
  {
    q: 'Are Plus, Pro, and Business subscriptions live right now?',
    a: 'Not yet. This page previews the upcoming FUN AI Premium experience and planned monthly INR pricing. No payments are collected and no features are locked behind billing today.',
  },
  {
    q: 'Will I be charged if I click Notify Me?',
    a: 'No. Clicking Notify Me only records your interest locally in your browser as a preview preference. You will never be billed automatically.',
  },
  {
    q: 'How are the plans priced?',
    a: 'Planned pricing is transparent and month-to-month in Indian Rupees: Standard at ₹0, Plus at ₹399, Pro at ₹699, and Business at ₹1,099 per month.',
  },
  {
    q: 'What happens to my existing chats, memory, and games?',
    a: 'Everything remains fully intact. Upgrading in the future will simply expand your daily token allowance, upload size, memory vault, and priority speed tier.',
  },
  {
    q: 'Who created FUN AI?',
    a: `${APP_IDENTITY.name} was created by ${APP_IDENTITY.creator}.`,
  },
];

export const PremiumPage: React.FC<PremiumPageProps> = ({
  userEmail,
  isUnlimitedAccount,
  onBackToChat,
}) => {
  const [notifiedTiers, setNotifiedTiers] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(WAITLIST_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setNotifiedTiers(parsed.filter((t): t is string => typeof t === 'string'));
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const handleInterest = (tierId: PremiumTierId, planName: string) => {
    if (tierId === 'free') {
      onBackToChat();
      return;
    }
    setNotifiedTiers((prev) => {
      const exists = prev.includes(tierId);
      const next = exists ? prev.filter((id) => id !== tierId) : [...prev, tierId];
      try {
        localStorage.setItem(WAITLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      showToast(
        exists
          ? `Removed ${planName} from your preview waitlist.`
          : `Saved! ${planName} is coming soon — we noted your interest.`
      );
      return next;
    });
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#FFFFFF] text-[#000000]">
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
        {/* Top Bar */}
        <div className="mb-10 flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <button
            type="button"
            onClick={onBackToChat}
            className="inline-flex items-center gap-2 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#000000] transition-colors hover:bg-[#F5F5F5] whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Chat
          </button>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#000000] bg-[#FFFFFF] px-3 py-1 text-[11px] font-semibold tracking-wider text-[#000000] uppercase">
            <Crown className="h-3 w-3" />
            Preview · Coming Soon
          </span>
        </div>

        {/* Hero Section */}
        <section className="mx-auto mb-12 max-w-3xl text-center">
          <p className="mb-3 text-[11px] font-semibold tracking-[0.22em] text-[#525252] uppercase">
            FUN AI Membership
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#000000] sm:text-5xl">
            Quiet power, reserved for VIPs.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-[#404040] sm:text-base">
            Meet the upcoming tiers of FUN AI — higher token ceilings, priority smart reasoning,
            extended voice conversations, and executive governance. Billing is not active yet; all
            paid features launch soon.
          </p>

          <div className="mt-6 inline-flex flex-wrap items-center justify-center gap-x-6 gap-y-2 rounded-md border border-[#E5E5E5] bg-[#FAFAFA] px-4 py-2.5 text-xs text-[#404040]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#000000]">
              <Sparkles className="h-3.5 w-3.5" />
              All Premium features launching soon
            </span>
            <span className="hidden h-3 w-px bg-[#D4D4D4] sm:block" />
            <span>No card required · Preview only</span>
          </div>
        </section>

        {/* Exclusive Root/Unlimited VIP Card */}
        {isUnlimitedAccount && (
          <section className="mb-12 rounded-xl border border-[#000000] bg-[#000000] p-6 text-[#FFFFFF] sm:p-8">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-[0.18em] text-[#D4D4D4] uppercase">
                  <ShieldCheck className="h-4 w-4 text-[#FFFFFF]" />
                  Active VIP Account
                </div>
                <h2 className="flex items-center gap-2.5 text-xl font-semibold tracking-tight sm:text-2xl">
                  <InfinityIcon className="h-6 w-6 shrink-0" />
                  Unlimited Token Access Enabled
                </h2>
                <p className="max-w-2xl text-sm leading-relaxed text-[#D4D4D4]">
                  Signed in as <span className="font-medium text-[#FFFFFF]">{userEmail || ADMIN_EMAIL}</span>.
                  Your account permanently bypasses daily token caps and receives priority extended
                  output limits across chat and coding analysis.
                </p>
              </div>
              <div className="shrink-0 rounded-lg border border-[#333333] bg-[#141414] px-5 py-3.5 text-left sm:text-right">
                <div className="text-[11px] tracking-wider text-[#A3A3A3] uppercase">Allowance</div>
                <div className="mt-0.5 font-mono text-2xl font-semibold tabular-nums text-[#FFFFFF]">
                  ∞ Unlimited
                </div>
                <div className="mt-0.5 text-[11px] text-[#A3A3A3]">Verified Admin</div>
              </div>
            </div>
          </section>
        )}

        {/* Pricing Tiers Grid */}
        <section className="mb-16">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
            {PREMIUM_PLANS.map((plan) => {
              const isHighlighted = Boolean(plan.highlighted);
              const isNotified = notifiedTiers.includes(plan.id);
              const isFree = plan.id === 'free';

              return (
                <article
                  key={plan.id}
                  className={`flex flex-col rounded-xl border p-6 transition-colors ${
                    isHighlighted
                      ? 'border-[#000000] bg-[#000000] text-[#FFFFFF]'
                      : 'border-[#E5E5E5] bg-[#FFFFFF] text-[#000000] hover:border-[#000000]/40'
                  }`}
                >
                  <div className="mb-4 flex min-h-[24px] items-center justify-between gap-2">
                    <h3 className="text-base font-semibold tracking-tight">{plan.name}</h3>
                    {plan.badge && (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase whitespace-nowrap ${
                          isHighlighted
                            ? 'bg-[#FFFFFF] text-[#000000]'
                            : 'border border-[#E5E5E5] bg-[#FAFAFA] text-[#000000]'
                        }`}
                      >
                        {plan.badge}
                      </span>
                    )}
                  </div>

                  <div className="mb-3 flex items-baseline gap-1.5">
                    <span className="font-display text-4xl font-semibold tracking-tight tabular-nums">
                      ₹{plan.priceInr.toLocaleString('en-IN')}
                    </span>
                    <span
                      className={`text-xs ${
                        isHighlighted ? 'text-[#A3A3A3]' : 'text-[#525252]'
                      }`}
                    >
                      {plan.billingLabel}
                    </span>
                  </div>

                  <p
                    className={`mb-4 min-h-[40px] text-xs leading-relaxed ${
                      isHighlighted ? 'text-[#D4D4D4]' : 'text-[#525252]'
                    }`}
                  >
                    {plan.tagline}
                  </p>

                  <div
                    className={`mb-5 rounded-md border px-3 py-2 text-xs font-medium tabular-nums ${
                      isHighlighted
                        ? 'border-[#2E2E2E] bg-[#141414] text-[#FFFFFF]'
                        : 'border-[#E5E5E5] bg-[#FAFAFA] text-[#000000]'
                    }`}
                  >
                    {plan.tokenAllowance}
                  </div>

                  <ul className="mb-6 flex-1 space-y-2.5">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5 text-xs leading-relaxed">
                        <Check
                          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                            isHighlighted ? 'text-[#FFFFFF]' : 'text-[#000000]'
                          }`}
                        />
                        <span className={isHighlighted ? 'text-[#E5E5E5]' : 'text-[#262626]'}>
                          {feat}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <button
                    type="button"
                    onClick={() => handleInterest(plan.id, plan.name)}
                    className={`inline-flex w-full items-center justify-center gap-2 rounded-md px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      isHighlighted
                        ? isNotified
                          ? 'border border-[#FFFFFF] bg-[#141414] text-[#FFFFFF] hover:bg-[#262626]'
                          : 'bg-[#FFFFFF] text-[#000000] hover:bg-[#E5E5E5]'
                        : isFree
                          ? 'border border-[#E5E5E5] bg-[#FAFAFA] text-[#000000] hover:bg-[#E5E5E5]'
                          : isNotified
                            ? 'border border-[#000000] bg-[#F5F5F5] text-[#000000] hover:bg-[#E5E5E5]'
                            : 'bg-[#000000] text-[#FFFFFF] hover:bg-[#262626]'
                    }`}
                  >
                    {isFree ? (
                      plan.ctaLabel
                    ) : isNotified ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        On Waitlist
                      </>
                    ) : (
                      <>
                        <Bell className="h-3.5 w-3.5" />
                        Coming Soon · Notify Me
                      </>
                    )}
                  </button>
                </article>
              );
            })}
          </div>
        </section>

        {/* Feature Comparison Matrix */}
        <section className="mb-16">
          <div className="mb-6 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-[#000000]">
                Plan Comparison
              </h2>
              <p className="text-xs text-[#525252]">
                Side-by-side overview of upcoming FUN AI capacities.
              </p>
            </div>
            <span className="text-[11px] font-medium text-[#525252]">
              All prices in INR · Preview specifications
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E5E5] bg-[#FAFAFA] text-[#000000]">
                  <th className="px-4 py-3.5 font-semibold">Capability</th>
                  <th className="px-4 py-3.5 font-semibold">Standard (₹0)</th>
                  <th className="px-4 py-3.5 font-semibold">Plus (₹399)</th>
                  <th className="bg-[#000000] px-4 py-3.5 font-semibold text-[#FFFFFF]">
                    Pro (₹699)
                  </th>
                  <th className="px-4 py-3.5 font-semibold">Business (₹1,099)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5E5]">
                {PREMIUM_COMPARISON_ROWS.map((row) => (
                  <tr key={row.feature} className="hover:bg-[#FAFAFA]">
                    <td className="px-4 py-3 font-medium text-[#000000]">{row.feature}</td>
                    <td className="px-4 py-3 tabular-nums text-[#525252]">{row.free}</td>
                    <td className="px-4 py-3 tabular-nums text-[#262626]">{row.plus}</td>
                    <td className="bg-[#FAFAFA] px-4 py-3 font-semibold tabular-nums text-[#000000]">
                      {row.pro}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-[#000000]">{row.business}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Executive Highlights */}
        <section className="mb-16 grid grid-cols-1 gap-4 md:grid-cols-3">
          {[
            {
              title: 'Zero-Queue Speed',
              body: 'Dedicated routing lanes designed for instant coding assistance, live voice dialogue, and research synthesis.',
            },
            {
              title: 'Executive Privacy',
              body: 'Strict account isolation, transparent memory controls, and complete ownership of every conversation.',
            },
            {
              title: 'Built for India & Global',
              body: 'Straightforward INR monthly pricing with fluent English, Hindi, and Hinglish intelligence out of the box.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-xl border border-[#E5E5E5] bg-[#FFFFFF] p-5"
            >
              <h3 className="text-sm font-semibold text-[#000000]">{item.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#525252]">{item.body}</p>
            </div>
          ))}
        </section>

        {/* FAQ */}
        <section className="mx-auto max-w-3xl">
          <h2 className="mb-4 text-xl font-semibold tracking-tight text-[#000000]">
            Frequently Asked Questions
          </h2>
          <div className="divide-y divide-[#E5E5E5] rounded-xl border border-[#E5E5E5]">
            {PREMIUM_FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-xs font-semibold text-[#000000] hover:bg-[#FAFAFA] sm:text-sm"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#525252] transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-xs leading-relaxed text-[#404040] sm:text-sm">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Subtle toast notification */}
        {toast && (
          <div className="fixed right-5 bottom-5 z-50 rounded-md border border-[#000000] bg-[#000000] px-4 py-2.5 text-xs font-medium text-[#FFFFFF]">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
};
