'use client';
import { MessageCircle, Mail, Phone, ArrowRight } from 'lucide-react';

export default function ContactPage() {
  const phoneNumber = '+256756348528';
  const emailAddress = 'akandwanahojonan256@gmail.com';
  // Build the WhatsApp deep-link from the same contact number (strip +, spaces).
  const whatsappNumber = phoneNumber.replace(/[^0-9]/g, '');
  const whatsappLink = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent('Hello! I have a message for Christ-Like.')}`;

  const channels = [
    {
      icon: MessageCircle,
      label: 'WhatsApp',
      sub: 'Fastest way to reach us',
      cta: 'Start chat',
      href: whatsappLink,
      external: true,
      primary: true,
    },
    {
      icon: Phone,
      label: 'Call us',
      sub: 'Speak with someone directly',
      cta: 'Call now',
      href: `tel:${phoneNumber}`,
      external: false,
      primary: false,
    },
    {
      icon: Mail,
      label: 'Email us',
      sub: 'For details and longer notes',
      cta: 'Send email',
      href: `mailto:${emailAddress}`,
      external: false,
      primary: false,
    },
  ];

  const btnBase =
    'inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap';
  const btnPrimary = 'bg-[#D4A5A5] text-white hover:bg-[#C99595]';
  const btnGhost = 'border border-[#5A4A4A]/20 text-[#5A4A4A] hover:bg-[#5A4A4A]/5';

  return (
    <div className="min-h-screen bg-[#F5EFE6]">
      <div className="max-w-xl mx-auto px-6 py-20 md:py-28">
        {/* Header */}
        <header className="text-center mb-12">
          <p className="text-sm text-[#D4A5A5] mb-3">Contact</p>
          <h1 className="font-[family-name:var(--font-display)] text-4xl md:text-5xl text-[#5A4A4A] leading-tight">
            We&apos;d love to hear from you
          </h1>
          <p className="mt-4 text-[#5A4A4A]/70 leading-relaxed">
            Reach us whichever way suits you best — tap a button and we&apos;ll open it right up.
          </p>
        </header>

        {/* Contact channels — clean rows, one action button each */}
        <div className="border-t border-[#5A4A4A]/10">
          {channels.map(({ icon: Icon, label, sub, cta, href, external, primary }) => (
            <div
              key={label}
              className="flex items-center justify-between gap-4 py-5 border-b border-[#5A4A4A]/10"
            >
              <div className="flex items-center gap-4 min-w-0">
                <Icon className="w-6 h-6 flex-shrink-0 text-[#5A4A4A]/50" strokeWidth={1.5} />
                <div className="min-w-0">
                  <p className="text-[#5A4A4A] font-medium leading-tight">{label}</p>
                  <p className="text-sm text-[#5A4A4A]/55 mt-0.5">{sub}</p>
                </div>
              </div>
              <a
                href={href}
                {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                className={`${btnBase} ${primary ? btnPrimary : btnGhost}`}
              >
                {cta}
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          ))}
        </div>

        <p className="mt-8 text-center text-sm text-[#5A4A4A]/60">
          We usually reply within a day — and always with care.
        </p>
      </div>
    </div>
  );
}
