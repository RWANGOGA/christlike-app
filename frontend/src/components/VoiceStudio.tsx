'use client';
/* Voice studio: record your own voice once, and the Bible can be read to you
   in it (AI voice clone via ElevenLabs). Recording happens live in the
   browser (no file uploads), so people clone only their own voice. */
import { useEffect, useRef, useState } from 'react';
import { Mic, Square, RotateCcw, ShieldCheck, Trash2, Check, AudioLines } from 'lucide-react';
import { Modal, Spinner, btn, inputCls } from '@/components/ui';
import { api, API_URL } from '@/lib/api';

export interface VoiceStatus {
  enabled: boolean;
  allowed: boolean;
  has_voice: boolean;
  voice: { name: string; created_at: string | null } | null;
  chapters_last_24h: number;
  daily_limit: number;
  consent_statement: string;
}

const MIN_SECONDS = 45;
const MAX_SECONDS = 180;

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return '';
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function VoiceStudio({
  open,
  onClose,
  status,
  onChanged,
  defaultName,
}: {
  open: boolean;
  onClose: () => void;
  status: VoiceStatus;
  onChanged: (s: VoiceStatus) => void;
  defaultName?: string;
}) {
  const [step, setStep] = useState<'manage' | 'consent' | 'record' | 'saving' | 'done'>(status.has_voice ? 'manage' : 'consent');
  const [ownVoice, setOwnVoice] = useState(false);
  const [agree, setAgree] = useState(false);
  const [name, setName] = useState(defaultName || '');
  const [passage, setPassage] = useState<string>('');
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState('');

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const secondsRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // The reading script: consent statement + a psalm, fetched live from the Bible API.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch(`${API_URL}/api/bible/chapter/PSA/23?translation=KJV`)
      .then((r) => (r.ok ? r.json() : []))
      .then((verses: { verse: number; text: string }[]) => {
        if (!cancelled && Array.isArray(verses)) setPassage(verses.map((v) => v.text).join(' '));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [open]);

  const cleanup = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    audioCtxRef.current?.close().catch(() => {});
    streamRef.current = null;
    audioCtxRef.current = null;
  };

  useEffect(() => () => cleanup(), []);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const startRecording = async () => {
    setError('');
    setBlob(null);
    setPreviewUrl(null);
    const mimeType = pickMimeType();
    if (!navigator.mediaDevices?.getUserMedia || !mimeType) {
      setError('This browser cannot record audio. Try Chrome, Edge or Safari.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      const rec = new MediaRecorder(stream, { mimeType });
      const parts: BlobPart[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      rec.onstop = () => {
        const b = new Blob(parts, { type: mimeType.split(';')[0] });
        setBlob(b);
        setPreviewUrl(URL.createObjectURL(b));
        cleanup();
      };
      recorderRef.current = rec;

      // input level meter, so people can see the mic is hearing them
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
        setLevel(Math.min(1, peak / 64));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();

      rec.start(1000);
      setRecording(true);
      setSeconds(0);
      secondsRef.current = 0;
      timerRef.current = setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
        if (secondsRef.current >= MAX_SECONDS) stopRecording();
      }, 1000);
    } catch {
      setError('Microphone access was blocked. Allow the microphone for this site and try again.');
      cleanup();
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    if (timerRef.current) clearInterval(timerRef.current);
    setRecording(false);
    setLevel(0);
  };

  const createVoice = async () => {
    if (!blob) return;
    setStep('saving');
    setError('');
    try {
      const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
      const form = new FormData();
      form.append('file', new File([blob], `voice-sample.${ext}`, { type: blob.type }));
      form.append('consent', String(agree));
      form.append('own_voice', String(ownVoice));
      form.append('name', name.trim());
      const next: VoiceStatus = await api.postForm('/api/voice/clone', form);
      onChanged(next);
      setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create your voice.');
      setStep('record');
    }
  };

  const deleteVoice = async () => {
    if (!confirm('Delete your AI voice? Chapters recorded in it will be removed too.')) return;
    try {
      await api.del('/api/voice');
      onChanged({ ...status, has_voice: false, voice: null, chapters_last_24h: 0 });
      setStep('consent');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete your voice.');
    }
  };

  const close = () => {
    stopRecording();
    cleanup();
    onClose();
  };

  return (
    <Modal open={open} onClose={close} title={step === 'manage' ? 'Your reading voice' : 'Read the Bible in your voice'}>
      <div className="space-y-5">
        {error && <p className="text-sm border rounded-xl px-4 py-3 bg-red-50 border-red-200 text-red-700">{error}</p>}

        {step === 'manage' && status.voice && (
          <>
            <div className="flex items-center gap-4 rounded-xl bg-white border border-ink/10 p-4">
              <div className="w-12 h-12 rounded-full bg-gold/15 flex items-center justify-center">
                <AudioLines className="w-6 h-6 text-gold-deep" />
              </div>
              <div>
                <p className="font-medium text-ink">{status.voice.name}</p>
                <p className="text-xs text-ink/50">
                  {status.chapters_last_24h} of {status.daily_limit} new chapters used in the last 24 hours. Chapters you’ve played before are free to replay.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setStep('consent')} className={btn('secondary', 'px-4 py-2.5')}>
                <RotateCcw className="w-4 h-4" /> Record again
              </button>
              <button onClick={deleteVoice} className={btn('danger', 'px-4 py-2.5')}>
                <Trash2 className="w-4 h-4" /> Delete my voice
              </button>
            </div>
          </>
        )}

        {step === 'consent' && (
          <>
            <p className="text-sm text-ink/70 leading-relaxed">
              Record yourself reading for about a minute. An AI voice service (ElevenLabs) learns your voice from it, and
              the Bible can then be read to you in your own voice. Your recording goes straight to the voice service and
              isn’t stored by CHRIST-LIKE. You can delete your voice at any time.
            </p>
            <label className="block">
              <span className="text-xs font-medium text-ink/70">Name for your voice</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={`${inputCls} mt-1`} placeholder="e.g. Jonan" />
            </label>
            <div className="space-y-3 rounded-xl border border-gold/30 bg-gold/5 p-4">
              <label className="flex items-start gap-3 text-sm text-ink cursor-pointer">
                <input type="checkbox" checked={ownVoice} onChange={(e) => setOwnVoice(e.target.checked)} className="mt-0.5 rounded border-ink/30" />
                <span>This will be <strong>my own voice</strong>. I won’t record or imitate anyone else.</span>
              </label>
              <label className="flex items-start gap-3 text-sm text-ink cursor-pointer">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 rounded border-ink/30" />
                <span>{status.consent_statement}</span>
              </label>
            </div>
            <button
              disabled={!ownVoice || !agree}
              onClick={() => setStep('record')}
              className={btn('gold', 'w-full px-5 py-3')}
            >
              <ShieldCheck className="w-4 h-4" /> Continue to recording
            </button>
          </>
        )}

        {step === 'record' && (
          <>
            <div className="rounded-xl bg-white border border-ink/10 p-4 max-h-56 overflow-y-auto">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gold-deep mb-2">Read this aloud, clearly and naturally</p>
              <p className="font-serif text-[15px] text-ink leading-relaxed">
                {status.consent_statement}
                {passage ? <><br /><br />Psalm 23. {passage}</> : null}
              </p>
            </div>
            <p className="text-xs text-ink/50">Find a quiet room, hold the phone about a hand’s length away, and read at your normal pace. At least {MIN_SECONDS} seconds: if you finish early, read the psalm again.</p>

            <div className="flex flex-col items-center gap-3 py-2">
              <button
                onClick={recording ? stopRecording : startRecording}
                className={`relative w-20 h-20 rounded-full flex items-center justify-center transition ${recording ? 'bg-red-500 text-white' : 'bg-ink text-cream hover:bg-night'}`}
                aria-label={recording ? 'Stop recording' : 'Start recording'}
              >
                {recording && (
                  <span className="absolute inset-0 rounded-full bg-red-500/40" style={{ transform: `scale(${1 + level * 0.5})`, transition: 'transform 80ms' }} />
                )}
                {recording ? <Square className="w-7 h-7 relative" fill="currentColor" /> : <Mic className="w-8 h-8" />}
              </button>
              <p className="text-sm tabular-nums text-ink/70">
                {recording ? `Recording ${fmt(seconds)}` : blob ? `Recorded ${fmt(seconds)}` : 'Tap to start recording'}
                {recording && seconds < MIN_SECONDS && <span className="text-ink/40"> · keep going</span>}
              </p>
            </div>

            {previewUrl && !recording && (
              <div className="space-y-3">
                <audio src={previewUrl} controls className="w-full" />
                {seconds < MIN_SECONDS ? (
                  <p className="text-xs text-red-600">That was a bit short. Please record at least {MIN_SECONDS} seconds for a natural voice.</p>
                ) : null}
                <div className="flex gap-2">
                  <button onClick={startRecording} className={btn('secondary', 'px-4 py-2.5')}>
                    <RotateCcw className="w-4 h-4" /> Re-record
                  </button>
                  <button onClick={createVoice} disabled={seconds < MIN_SECONDS} className={btn('gold', 'flex-1 px-5 py-2.5')}>
                    <Check className="w-4 h-4" /> Create my voice
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {step === 'saving' && (
          <div className="flex flex-col items-center text-center gap-3 py-8">
            <Spinner className="w-8 h-8" />
            <p className="text-sm text-ink/70">Creating your voice… this takes a few seconds.</p>
          </div>
        )}

        {step === 'done' && (
          <div className="text-center space-y-4 py-4">
            <div className="w-14 h-14 rounded-full bg-emerald-50 flex items-center justify-center mx-auto">
              <Check className="w-7 h-7 text-emerald-600" />
            </div>
            <div>
              <p className="font-display text-lg text-ink">Your voice is ready</p>
              <p className="text-sm text-ink/60 mt-1">Choose <strong>My voice</strong> in the player and press play. The first play of each chapter takes a little while to prepare.</p>
            </div>
            <button onClick={close} className={btn('gold', 'px-6 py-2.5')}>Start listening</button>
          </div>
        )}
      </div>
    </Modal>
  );
}
