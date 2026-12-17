'use client';
import { useState, useEffect } from 'react';
import { api } from '@/lib/api';
import {
  PageShell, PageHeader, Card, Modal, EmptyState, Field,
  btn, inputCls, textareaCls,
} from '@/components/ui';
import { FileText, Plus, Edit2, Trash2, Download, Save, Search, X } from 'lucide-react';

interface Note { id: number; title: string; note_text: string; created_at: string }

export default function NotesPage() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [showEditor, setShowEditor] = useState(false);
  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [isAuthed, setIsAuthed] = useState(false);
  const [query, setQuery] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    const checkAuth = async () => {
      try {
        await api.get('/users/me');
        setIsAuthed(true);
        loadNotes();
      } catch {
        setIsAuthed(false);
        setLoading(false);
      } finally {
        setCheckingAuth(false);
      }
    };
    checkAuth();
  }, []);

  const loadNotes = async () => {
    try {
      setNotes(await api.get('/api/notes'));
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = () => { setSaveError(''); setEditingNote(null); setTitle(''); setContent(''); setShowEditor(true); };
  const handleEdit = (note: Note) => { setSaveError(''); setEditingNote(note); setTitle(note.title); setContent(note.note_text); setShowEditor(true); };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError('');
    try {
      if (editingNote) await api.patch(`/api/notes/${editingNote.id}`, { title, note_text: content });
      else await api.post('/api/notes', { title, note_text: content });
      setShowEditor(false);
      loadNotes();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save note');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this note?')) return;
    try {
      await api.del(`/api/notes/${id}`);
      loadNotes();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to delete note');
    }
  };

  const handleDownload = (format: 'txt' | 'md' | 'json') => {
    let body = '', filename = '', mime = '';
    if (format === 'json') { body = JSON.stringify(notes, null, 2); filename = 'my-notes.json'; mime = 'application/json'; }
    else if (format === 'md') { body = notes.map((n) => `# ${n.title}\n\n${n.note_text}\n\n---\n`).join('\n'); filename = 'my-notes.md'; mime = 'text/markdown'; }
    else { body = notes.map((n) => `${n.title}\n${'='.repeat(n.title.length)}\n\n${n.note_text}\n\n`).join('\n'); filename = 'my-notes.txt'; mime = 'text/plain'; }
    const url = URL.createObjectURL(new Blob([body], { type: mime }));
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
    setExportOpen(false);
  };

  const q = query.trim().toLowerCase();
  const shown = q ? notes.filter((n) => n.title.toLowerCase().includes(q) || n.note_text.toLowerCase().includes(q)) : notes;

  if (checkingAuth || loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-parchment">
        <div className="w-8 h-8 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAuthed) {
    return (
      <PageShell width="sm">
        <EmptyState
          icon={FileText}
          title="Log in to access your notes"
          message="Your notes are private to your account. Sign in to view and capture your insights."
          action={<a href="/" className={btn('primary', 'px-6 py-2.5')}>Log In</a>}
        />
      </PageShell>
    );
  }

  return (
    <PageShell width="lg">
      <PageHeader
        eyebrow="Personal"
        title="My Notes"
        subtitle="Capture what He’s showing you, so you can look back and remember how far you’ve come."
        actions={
          <>
            <button onClick={handleCreate} className={btn('primary', 'px-4 py-2.5')}>
              <Plus className="w-4 h-4" /> New Note
            </button>
            <div className="relative">
              <button onClick={() => setExportOpen((o) => !o)} disabled={!notes.length} aria-expanded={exportOpen} className={btn('secondary', 'px-4 py-2.5')}>
                <Download className="w-4 h-4" /> Export
              </button>
              <div className={`absolute right-0 mt-2 w-44 bg-white rounded-xl shadow-lg border border-ink/10 transition z-10 overflow-hidden ${exportOpen ? '' : 'hidden'}`}>
                {(['txt', 'md', 'json'] as const).map((f) => (
                  <button key={f} onClick={() => handleDownload(f)} className="w-full text-left px-4 py-2.5 text-sm hover:bg-cream transition">
                    {f === 'txt' ? 'Plain Text (.txt)' : f === 'md' ? 'Markdown (.md)' : 'JSON (.json)'}
                  </button>
                ))}
              </div>
            </div>
          </>
        }
      />

      {notes.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No notes yet"
          message="Start capturing your thoughts and insights."
          action={<button onClick={handleCreate} className={btn('primary', 'px-6 py-2.5')}><Plus className="w-4 h-4" /> Create Your First Note</button>}
        />
      ) : (
        <>
        <div className="relative mb-5">
          <Search className="w-4 h-4 text-ink/35 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${notes.length} notes…`} className={`${inputCls} pl-10 pr-10`} aria-label="Search notes" />
          {query && <button onClick={() => setQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-ink/40 hover:text-ink" aria-label="Clear search"><X className="w-4 h-4" /></button>}
        </div>
        {shown.length === 0 && <p className="text-sm text-ink/50 text-center py-10">No notes match “{query}”.</p>}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {shown.map((note) => (
            <Card key={note.id} className="p-5 md:p-6 hover:shadow-md transition">
              <div className="flex items-start justify-between mb-3 gap-2">
                <h3 className="font-display text-lg text-ink line-clamp-1">{note.title}</h3>
                <div className="flex gap-1 flex-shrink-0">
                  <button onClick={() => handleEdit(note)} aria-label={`Edit ${note.title}`} className="p-1.5 rounded-lg hover:bg-ink/5 text-ink/50 transition"><Edit2 className="w-4 h-4" /></button>
                  <button onClick={() => handleDelete(note.id)} aria-label={`Delete ${note.title}`} className="p-1.5 rounded-lg hover:bg-red-50 text-red-600 transition"><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
              <p className="text-sm text-ink/70 line-clamp-4 mb-4 whitespace-pre-wrap">{note.note_text}</p>
              <p className="text-xs text-ink/40">{new Date(note.created_at).toLocaleDateString()}</p>
            </Card>
          ))}
        </div>
        </>
      )}

      <Modal open={showEditor} onClose={() => setShowEditor(false)} title={editingNote ? 'Edit Note' : 'New Note'}>
        <form onSubmit={handleSave} className="space-y-4">
          {saveError && <p className="text-sm border rounded-xl px-4 py-3 bg-red-50 border-red-200 text-red-700">{saveError}</p>}
          <Field label="Title" required>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Enter note title..." className={inputCls} required />
          </Field>
          <Field label="Content" required>
            <textarea value={content} onChange={(e) => setContent(e.target.value)} placeholder="Write your thoughts..." rows={10} className={textareaCls} required />
          </Field>
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-3">
            <button type="button" onClick={() => setShowEditor(false)} className={btn('secondary', 'px-5 py-2.5')}>Cancel</button>
            <button type="submit" disabled={saving} className={btn('primary', 'px-5 py-2.5')}><Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save Note'}</button>
          </div>
        </form>
      </Modal>
    </PageShell>
  );
}
