'use client';

import { useState, useEffect } from 'react';
import { ArrowRight, MessageCircle, BookOpen, Users, Heart } from 'lucide-react';

const ROTATING = ['Share the Bible', 'Share a Verse', 'Transform Lives', 'Spread the Word', 'Build Community'];

export default function AboutPage() {
  const [action, setAction] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setAction((p) => (p + 1) % ROTATING.length), 3000);
    return () => clearInterval(id);
  }, []);

  const whatsappLink = `https://wa.me/256756348528?text=${encodeURIComponent(
    'Hello! I would like to become a partner with Christ-Like and help share Scripture with the world.'
  )}`;

  return (
    <main className="bg-parchment text-ink pt-24 md:pt-28">
      {/* Mission hero */}
      <section className="relative min-h-[70vh] flex items-end overflow-hidden">
        <img
          src="https://i.swncdn.com/media/640w/via/8240-man-holding-phone-streaming-audio-bible-getty.jpg"
          alt="Reading Scripture on a phone"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-night via-night/70 to-night/30" />
        <div className="relative max-w-5xl mx-auto w-full px-6 pb-16 pt-28">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold mb-4">Our Mission</p>
          <h1 className="font-display text-4xl sm:text-6xl leading-tight text-cream max-w-2xl">
            To lead people to become fully devoted followers of <span className="italic text-gold">Christ.</span>
          </h1>
        </div>
      </section>

      {/* Story */}
      <section className="py-20 sm:py-28">
        <div className="max-w-5xl mx-auto px-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-deep mb-4">Our Story</p>
          <h2 className="font-display text-3xl sm:text-5xl leading-tight text-ink mb-6 max-w-3xl">
            It all started with a question:
            <span className="block italic text-ink/50 pt-2">“How could new technology change the way we engage with the Bible?”</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-10 mt-12">
            <div className="space-y-5 text-ink/60 leading-relaxed">
              <p>
                At Christ-Like, we believe something powerful happens when people draw near to
                God through Scripture. That belief began with a simple desire to remove the
                barriers that kept people from reading the Bible.
              </p>
              <p>
                What started as a question has become a movement — getting Scripture to people
                around the world like never before. From audio devotionals to interactive reading,
                everything we build centers on one mission: helping you become more like Jesus.
              </p>
            </div>
            <blockquote className="bg-white rounded-2xl border border-ink/8 shadow-sm p-8 flex flex-col justify-center">
              <BookOpen className="w-8 h-8 text-gold mb-5" strokeWidth={1.5} />
              <p className="font-display text-xl italic text-ink leading-relaxed">
                “Your word is a lamp for my feet, a light on my path.”
              </p>
              <cite className="mt-4 text-sm font-medium text-gold-deep not-italic">— Psalm 119:105</cite>
            </blockquote>
          </div>
        </div>
      </section>

      {/* Values */}
      <section className="py-20 bg-cream border-y border-ink/5">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center mb-14">
            <h2 className="font-display text-3xl sm:text-4xl text-ink mb-4">What guides everything we build</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              { icon: BookOpen, t: 'Scripture First', b: 'Every feature points back to the Bible — God-breathed and unfailing.' },
              { icon: Heart, t: 'Heart Formation', b: 'Not just more information, but real transformation from the inside out.' },
              { icon: Users, t: 'Global Family', b: 'From translators to local churches, we bring Scripture to life in every context.' },
            ].map(({ icon: Icon, t, b }) => (
              <div key={t} className="bg-white rounded-2xl border border-ink/8 shadow-sm p-8 text-center">
                <div className="w-12 h-12 rounded-xl bg-gold/12 flex items-center justify-center mx-auto mb-5">
                  <Icon className="w-6 h-6 text-gold-deep" strokeWidth={1.75} />
                </div>
                <h3 className="font-display text-lg text-ink mb-2">{t}</h3>
                <p className="text-ink/55 text-sm leading-relaxed">{b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-24">
        <div className="max-w-3xl mx-auto px-6 text-center">
          <h2 className="font-display text-3xl sm:text-4xl text-ink mb-4">
            Be part of what God is doing through <span className="italic text-gold-deep">Christ-Like</span>
          </h2>
          <p className="text-ink/60 text-lg leading-relaxed mb-10 max-w-xl mx-auto">
            Every feature, every translation, every life transformed is made possible by a
            community of people who believe in the power of Scripture. Whether you give, serve,
            or share — your part matters.
          </p>
          <a
            href={whatsappLink}
            target="_blank"
            rel="noopener noreferrer"
            className="group inline-flex items-center justify-center gap-3 px-8 py-4 rounded-xl bg-ink text-cream font-semibold hover:bg-night transition"
          >
            <MessageCircle className="w-5 h-5" />
            <span className="min-w-[150px] text-left">{ROTATING[action]}</span>
            <ArrowRight className="w-5 h-5 transition-transform group-hover:translate-x-1" />
          </a>
        </div>
      </section>
    </main>
  );
}
