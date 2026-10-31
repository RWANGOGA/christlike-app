'use client';
import { MessageCircle, Mail, Phone, Heart } from 'lucide-react';
import Link from 'next/link';

export default function ContactPage() {
  const phoneNumber = '+256756348528';
  const emailAddress = 'akandwanahojonan256@gmail.com';
  const whatsappLink = `https://wa.me/256756348528?text=${encodeURIComponent('Hello! I have a message for Christ-Like.')}`;

  return (
    <main className="bg-parchment text-ink min-h-screen pt-32 pb-24 px-6">
      <div className="max-w-4xl mx-auto">
        <header className="text-center mb-14">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-deep mb-3">Contact</p>
          <h1 className="font-display text-4xl md:text-5xl text-ink mb-4">Get in touch</h1>
          <p className="text-ink/55 text-lg max-w-2xl mx-auto">
            We’d love to hear from you — questions, suggestions, or just to share your story.
          </p>
        </header>

        {/* WhatsApp — primary */}
        <div className="bg-white rounded-2xl border border-ink/8 shadow-sm p-8 md:p-10 text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-gold/12 flex items-center justify-center mx-auto mb-5">
            <MessageCircle className="w-7 h-7 text-gold-deep" strokeWidth={1.5} />
          </div>
          <h2 className="font-display text-2xl text-ink mb-3">Send us a message</h2>
          <p className="text-ink/55 mb-7 max-w-md mx-auto">
            The fastest way to reach us — tap below to start a WhatsApp chat.
          </p>
          <Link
            href={whatsappLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 bg-ink text-cream px-8 py-3.5 rounded-xl font-semibold hover:bg-night transition"
          >
            <MessageCircle className="w-4 h-4" /> Start a chat
          </Link>
        </div>

        {/* Email & phone */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          <div className="bg-white rounded-2xl border border-ink/8 shadow-sm p-8">
            <div className="w-11 h-11 rounded-xl bg-ink/5 flex items-center justify-center mb-5">
              <Mail className="w-5 h-5 text-ink" strokeWidth={1.75} />
            </div>
            <h2 className="font-display text-lg text-ink mb-2">Email us</h2>
            <a href={`mailto:${emailAddress}`} className="text-gold-deep hover:underline underline-offset-2 break-all text-sm font-medium">
              {emailAddress}
            </a>
          </div>

          <div className="bg-white rounded-2xl border border-ink/8 shadow-sm p-8">
            <div className="w-11 h-11 rounded-xl bg-ink/5 flex items-center justify-center mb-5">
              <Phone className="w-5 h-5 text-ink" strokeWidth={1.75} />
            </div>
            <h2 className="font-display text-lg text-ink mb-2">Give us a call</h2>
            <a href={`tel:${phoneNumber}`} className="inline-flex items-center gap-2 text-gold-deep hover:underline underline-offset-2 text-sm font-medium">
              {phoneNumber}
            </a>
          </div>
        </div>

        <div className="bg-cream rounded-2xl border border-ink/8 p-8 text-center">
          <div className="inline-flex items-center gap-2 mb-3">
            <Heart className="w-5 h-5 text-gold" fill="currentColor" />
            <span className="font-display text-lg text-ink">We’re here to help</span>
          </div>
          <p className="text-ink/55 leading-relaxed max-w-xl mx-auto">
            Whether you need technical support, want to share how Christ-Like has impacted your
            journey, or have questions about our mission — we’re here every step of the way.
          </p>
        </div>
      </div>
    </main>
  );
}
