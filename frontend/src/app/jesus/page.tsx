'use client';

import { Great_Vibes } from 'next/font/google';
import { BookOpen, Sun, Heart, Users, ArrowRight } from 'lucide-react';

const greatVibes = Great_Vibes({ subsets: ['latin'], weight: ['400'], variable: '--font-script' });

export default function JesusPage() {
  return (
    <main className="bg-parchment text-ink pt-24 md:pt-28">
      {/* Script hero */}
      <section className="bg-night min-h-[70vh] flex items-center justify-center overflow-hidden px-6">
        <h1 className={`${greatVibes.className} text-cream text-[16vw] sm:text-[12vw] leading-none tracking-tight select-none`}>
          Jesus Christ
        </h1>
      </section>

      {/* A new beginning */}
      <section className="py-20 sm:py-28 px-6">
        <div className="max-w-2xl mx-auto">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-deep mb-3 text-center">A New Beginning</p>
          <h2 className="font-display text-3xl sm:text-4xl text-ink text-center mb-12">To be truly made whole</h2>

          <div className="space-y-6 text-ink/70 text-lg leading-relaxed">
            <p>
              To be truly made whole is to surrender to God’s perfect plan for your life — turning
              from the shadows of our past and stepping into the marvelous light of Jesus, asking
              for His forgiveness and receiving the abundant life He promises.
            </p>
            <div className="bg-white rounded-2xl border border-ink/8 shadow-sm p-6">
              <p className="font-display italic text-ink text-lg leading-relaxed">
                “If you declare with your mouth that Jesus is Lord, and believe in your heart that
                God raised him from the dead, you will be saved.”
              </p>
              <p className="text-sm font-medium text-gold-deep mt-3">— Romans 10:9</p>
            </div>
            <p>
              Salvation is not something we earn; it is the ultimate free gift of grace. When we
              receive it, we are adopted into the family of God with an unshakeable acceptance.
            </p>
          </div>

          <div className="mt-12 bg-cream rounded-2xl border-l-4 border-gold p-8 shadow-sm">
            <p className="font-display text-xl text-ink mb-3">A prayer to begin</p>
            <p className="text-ink/70 leading-loose">
              Dear Jesus, I come to You today. I know I have fallen short, and I am sorry. I believe
              You died for my sins and rose again. I open my heart and accept Your free gift of
              salvation. Be my Lord and my Savior. Guide my steps and help me to walk in Your light
              all the days of my life.
              <br /><br />
              In Your holy name, Amen.
            </p>
          </div>
        </div>
      </section>

      {/* Who is Jesus — dark */}
      <section className="bg-ink py-20 sm:py-28 px-6">
        <div className="max-w-5xl mx-auto">
          <h2 className="font-display text-3xl sm:text-5xl text-cream text-center mb-16">Who is Jesus?</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-12 text-cream/70 text-lg leading-relaxed">
            <div className="space-y-6">
              <p>The questions we ask about God are endless — <span className="italic">“Is God real? What does He have to do with my life?”</span></p>
              <p>But on one thing the Bible is absolutely definite: the answer to the question, <span className="font-semibold text-cream">“Who is Jesus?”</span></p>
              <p>He is the Messiah, the Son of the Living God — in Him two worlds collide: heaven and earth, the divine and the human. He is not a myth. He is the living Christ.</p>
            </div>
            <div className="space-y-6">
              <blockquote className="bg-white/5 border-l-2 border-gold pl-6 py-3 rounded-r-xl">
                <p className="text-xs uppercase tracking-widest text-gold mb-2 font-semibold">C.S. Lewis</p>
                <p className="italic text-cream/90 leading-relaxed text-base">
                  “Here was something none of them had anticipated — a Man who claimed to be God,
                  and backed up the claim with a life so compelling that history itself had to bend
                  around Him.”
                </p>
              </blockquote>
              <p>The Bible calls Him <span className="font-semibold text-cream">“Immanuel”</span> — <span className="italic text-gold">“God with us.”</span> The personal friend who knows what you are going through and cares about you deeply.</p>
            </div>
          </div>
        </div>
      </section>

      {/* John 3:16 */}
      <section className="bg-cream py-24 px-6 border-y border-ink/5">
        <blockquote className="max-w-3xl mx-auto text-center">
          <p className="font-display text-2xl sm:text-4xl leading-snug text-ink">
            “For God so loved the world that he gave his one and only Son, that whoever believes in
            him shall not perish but have eternal life.”
          </p>
          <cite className="block mt-6 text-gold-deep font-medium not-italic">— John 3:16</cite>
        </blockquote>
      </section>

      {/* Jesus cares */}
      <section className="py-20 sm:py-28 px-6">
        <div className="max-w-2xl mx-auto text-center">
          <h2 className="font-display text-3xl sm:text-5xl text-ink mb-10">Jesus cares.</h2>
          <div className="space-y-6 text-ink/70 text-lg leading-relaxed text-left">
            <p>Often we disqualify ourselves from God’s love because of our history and failures. We believe the lie that we are too broken, too far gone. But we can never bridge that gap through self-improvement or good works.</p>
            <p>The Bible declares that <span className="font-semibold text-ink">nothing in all of creation can separate us from the love of God that is in Christ Jesus our Lord</span> (Romans 8:39). His love is based not on our performance, but on His perfect character.</p>
            <p className="font-display text-2xl text-center text-gold-deep pt-4">All we have to do is turn to Him.</p>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-ink py-24 px-6">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="font-display text-3xl sm:text-4xl text-cream mb-5">This is just the beginning</h2>
          <p className="text-cream/60 text-lg leading-relaxed mb-10 max-w-xl mx-auto">
            In your dashboard you’ll find daily devotions, the complete Bible with audio, a prayer
            community, and sermons to help you grow deeper in your faith.
          </p>
          <button
            onClick={() => (window.location.href = '/?modal=register')}
            className="inline-flex items-center justify-center gap-2 px-9 py-4 rounded-xl bg-gold text-night font-semibold hover:bg-gold/85 transition"
          >
            Begin Your Walk <ArrowRight className="w-5 h-5" />
          </button>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 mt-16 pt-12 border-t border-white/10">
            {[{ i: BookOpen, l: 'Bible Reader' }, { i: Sun, l: 'Devotions' }, { i: Heart, l: 'Prayer Wall' }, { i: Users, l: 'Community' }].map(({ i: Icon, l }) => (
              <div key={l} className="flex flex-col items-center gap-2">
                <Icon className="w-6 h-6 text-gold" strokeWidth={1.5} />
                <span className="text-sm text-cream/70">{l}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
