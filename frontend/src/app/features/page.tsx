'use client';

import { useState } from 'react';
import { Headphones, BookOpen, Heart, BarChart3, Users, ArrowRight } from 'lucide-react';
import Link from 'next/link';

const features = [
  { icon: Headphones, title: 'Audio Bible', description: 'Listen to Scripture anywhere. Narrated chapters keep God’s Word in your ears during your commute, workout, or quiet moments.', verse: '“Faith comes by hearing, and hearing by the word of Christ.” — Romans 10:17' },
  { icon: BookOpen, title: 'Daily Devotionals', description: 'Start your morning with curated reflections. Bite-sized spiritual nourishment to center your heart on Christ before the day begins.', verse: '“His mercies are new every morning; great is your faithfulness.” — Lamentations 3:23' },
  { icon: Heart, title: 'Prayer Community', description: 'Share requests and pray with others. Experience the power of corporate prayer in a safe, encouraging space.', verse: '“For where two or three gather in my name, there am I with them.” — Matthew 18:20' },
  { icon: BarChart3, title: 'Growth Tracking', description: 'Visualize your journey. Track reading streaks, memory verses, and daily habits to stay motivated in your walk.', verse: '“Let us run with perseverance the race marked out for us.” — Hebrews 12:1' },
  { icon: Users, title: 'Reading Plans', description: 'Structured guides through books of the Bible. Stay consistent with community-driven schedules and group studies.', verse: '“Your word is a lamp for my feet, a light on my path.” — Psalm 119:105' },
];

export default function FeaturesPage() {
  const [activeIndex, setActiveIndex] = useState(0);
  const advance = () => setActiveIndex((prev) => (prev + 1) % features.length);

  return (
    <main className="min-h-screen bg-parchment pt-24 md:pt-28 pb-20 px-6">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-14 lg:gap-20 items-center">
        {/* Editorial copy */}
        <div className="text-center lg:text-left">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-deep mb-4">
            Trusted by believers worldwide
          </p>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl leading-[1.1] text-ink mb-6">
            Built for discipleship.
            <span className="block italic text-gold-deep pt-1">Beloved by the Church.</span>
          </h1>
          <p className="text-ink/60 text-base sm:text-lg leading-relaxed mb-9 max-w-lg mx-auto lg:mx-0">
            Our tools help you stay present in God’s Word daily. When you open
            Christ-Like, you’re joining a trusted space where spiritual growth is
            already happening, all over the world.
          </p>
          <Link
            href="/?modal=register"
            className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-8 py-3.5 rounded-xl bg-ink text-cream font-medium hover:bg-night transition"
          >
            Start Your Journey <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {/* Card stack */}
        <div className="relative h-[420px] sm:h-[480px] w-full max-w-sm mx-auto lg:mx-0">
          {features.map((feature, index) => {
            const Icon = feature.icon;
            const isTop = index === activeIndex;
            const isPast = index < activeIndex;
            const offset = index - activeIndex;

            const translateY = isPast ? -320 : offset * 14;
            const rotate = isPast ? 5 : offset % 2 === 0 ? 2 : -2;
            const scale = isPast ? 0.9 : 1 - offset * 0.04;

            return (
              <div
                key={index}
                onClick={isTop ? advance : undefined}
                className={`absolute inset-0 bg-white rounded-2xl border border-ink/10 p-8 transition-all ease-in-out ${
                  isTop ? 'cursor-pointer shadow-lg' : 'shadow-sm'
                }`}
                style={{
                  transform: `translateY(${translateY}px) rotate(${rotate}deg) scale(${scale})`,
                  zIndex: 50 - index,
                  opacity: isPast ? 0 : 1,
                  transitionDuration: '600ms',
                }}
              >
                <div className="flex flex-col h-full justify-between">
                  <div>
                    <div className="w-12 h-12 rounded-xl bg-gold/12 flex items-center justify-center mb-6">
                      <Icon className="w-6 h-6 text-gold-deep" strokeWidth={1.75} />
                    </div>
                    <h3 className="font-display text-2xl text-ink mb-3">{feature.title}</h3>
                    <p className="text-ink/60 leading-relaxed text-sm">{feature.description}</p>
                  </div>
                  <div className="pt-5 border-t border-ink/8">
                    <p className="font-display italic text-gold-deep text-sm leading-relaxed">{feature.verse}</p>
                  </div>
                </div>

                {isTop && (
                  <div className="absolute top-5 right-6 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-widest text-ink/40">
                    {index < features.length - 1 ? (<>Click to continue <ArrowRight className="w-3 h-3" /></>) : 'Click to start over'}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </main>
  );
}
