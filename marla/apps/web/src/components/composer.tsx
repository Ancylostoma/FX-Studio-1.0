import { useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { FileText, Loader2, Mic, MicOff, Paperclip, Send, Square, X } from 'lucide-react';
import { errMsg } from '../lib/api.ts';
import { FILE_ACCEPT, sendFile } from '../lib/media.ts';
import { createRecognizer, speechSupported } from '../lib/speech.ts';
import { useI18n } from '../i18n/index.tsx';
import { PhotoButtons, PhotoTray, usePhotos } from './photos.tsx';
import { Button } from './ui.tsx';

/** What the person says to Juanita, with what goes with it. */
export interface Order {
  content: string;
  mediaIds: string[];
  documentIds: string[];
}

interface Attached {
  key: number;
  name: string;
  id?: string;
  part: number;
  error?: string;
  stop: AbortController;
}
const MAX_FILES = 5;

/** Documents that go with the next message. They stay in «Documentos». */
function useFiles() {
  const { t } = useI18n();
  const [items, setItems] = useState<Attached[]>([]);
  const ref = useRef<HTMLInputElement>(null);
  const next = useRef(0);
  const patch = (key: number, p: Partial<Attached>) => setItems((list) => list.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const add = (files: Iterable<File>) => {
    for (const file of [...files].slice(0, MAX_FILES - items.length)) {
      const item: Attached = { key: ++next.current, name: file.name, part: 0, stop: new AbortController() };
      setItems((list) => [...list, item]);
      sendFile<{ id: string }>('/api/documents', file, (part) => patch(item.key, { part }), item.stop.signal).then(
        (d) => patch(item.key, { id: d.id, part: 1 }),
        (err) => err.name !== 'AbortError' && patch(item.key, { error: errMsg(err) }),
      );
    }
  };
  return {
    items,
    add,
    ready: items.filter((x): x is Attached & { id: string } => Boolean(x.id)),
    busy: items.some((x) => !x.id && !x.error),
    remove: (key: number) => {
      items.find((x) => x.key === key)?.stop.abort();
      setItems((list) => list.filter((x) => x.key !== key));
    },
    clear: () => setItems([]),
    pick: () => ref.current?.click(),
    input: (
      <input
        ref={ref}
        type="file"
        accept={FILE_ACCEPT}
        multiple
        hidden
        aria-label={t('assistant.fileChoose')}
        onChange={(e) => {
          add(e.target.files ?? []);
          e.target.value = '';
        }}
      />
    ),
  };
}

function FileChips({ files }: { files: ReturnType<typeof useFiles> }) {
  const { t } = useI18n();
  if (!files.items.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {files.items.map((f) => (
        <li key={f.key} className={`flex items-center gap-2 rounded-lg border px-2 py-1 text-xs ${f.error ? 'border-red-400 text-red-600' : 'border-slate-300 dark:border-slate-700'}`}>
          <FileText className="h-3.5 w-3.5" aria-hidden />
          <span className="max-w-48 truncate">{f.name}</span>
          {f.error ? <span role="alert">{f.error}</span> : !f.id && <span>{Math.round(f.part * 100)} %</span>}
          <button type="button" aria-label={t(f.id || f.error ? 'photo.remove' : 'photo.cancel', { name: f.name })} onClick={() => files.remove(f.key)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}

const round = 'grid h-10 w-10 shrink-0 place-items-center rounded-full disabled:opacity-40';
const quiet = `${round} text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white`;

interface ComposerProps {
  id: string;
  text: string;
  onText: (text: string) => void;
  /** The box is emptied when it is over, and keeps everything if it fails. */
  onSend: (order: Order) => Promise<unknown>;
  sending: boolean;
  error?: unknown;
  /** While Juanita works, the button stops her instead of sending. */
  onStop?: () => void;
  stopping?: boolean;
  big?: boolean;
}

/** The box for orders, the same one in the home page and in a conversation. The photos and the files are behind the clip. */
export function Composer({ id, text, onText, onSend, sending, error, onStop, stopping, big }: ComposerProps) {
  const { t, locale } = useI18n();
  const [attaching, setAttaching] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const rec = useRef<ReturnType<typeof createRecognizer>>(null);
  const photos = usePhotos();
  const files = useFiles();
  useEffect(() => () => rec.current?.stop(), []);

  const uploading = photos.busy || files.busy;
  const nothing = !text.trim() && !photos.ready.length && !files.ready.length;
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (nothing || uploading || sending || onStop) return;
    rec.current?.stop();
    try {
      await onSend({ content: text.trim(), mediaIds: photos.ready.map((x) => x.media!.id), documentIds: files.ready.map((f) => f.id) });
    } catch {
      return; // `error` says why
    }
    onText('');
    photos.reset();
    files.clear();
    setAttaching(false);
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };
  const onDrop = (e: DragEvent) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    photos.add(e.dataTransfer.files);
    files.add([...e.dataTransfer.files].filter((f) => !f.type.startsWith('image/')));
  };
  const toggleVoice = () => {
    setVoiceError(null);
    if (listening) return rec.current?.stop();
    const r = createRecognizer(locale)!;
    const base = text ? `${text.trimEnd()} ` : '';
    r.onresult = (ev) => {
      let transcript = '';
      for (let i = 0; i < ev.results.length; i++) transcript += ev.results[i]![0].transcript;
      onText(base + transcript);
    };
    r.onend = () => setListening(false);
    r.onerror = (ev) => {
      setVoiceError(ev.error);
      setListening(false);
    };
    rec.current = r;
    r.start();
    setListening(true);
  };

  return (
    <form onSubmit={(e) => void submit(e)} onDragOver={(e) => e.preventDefault()} onDrop={onDrop} className="flex flex-col gap-2">
      {Boolean(error) && <p role="alert" className="text-sm text-red-600">{errMsg(error)}</p>}
      {voiceError && <p role="alert" className="text-sm text-amber-700">{voiceError}</p>}
      <PhotoTray photos={photos} />
      <FileChips files={files} />
      {files.input}
      {(attaching || uploading) && (
        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t('assistant.attachments')}>
          <PhotoButtons photos={photos} disabled={sending} compact />
          <Button size="sm" variant="ghost" disabled={sending} onClick={files.pick} icon={<FileText className="h-4 w-4" />}>
            {t('assistant.file')}
          </Button>
          {uploading && <span role="status" className="text-xs text-slate-500">{t('photo.wait')}</span>}
        </div>
      )}
      <div className={`rounded-[1.75rem] bg-linear-to-r from-violet-500 via-brand-600 to-blue-500 p-[1.5px] focus-within:p-[2px] ${big ? 'shadow-[0_0_2rem_-0.4rem] shadow-brand-500/60' : ''}`}>
        <div className={`flex items-end gap-1 rounded-[1.65rem] bg-white dark:bg-slate-900 ${big ? 'p-2 pl-3' : 'p-1.5 pl-2'}`}>
          <label htmlFor={id} className="sr-only">
            {t('assistant.placeholder')}
          </label>
          <textarea
            id={id}
            rows={1}
            value={text}
            onChange={(e) => onText(e.target.value)}
            onKeyDown={onKey}
            onPaste={(e) => {
              if (![...e.clipboardData.files].some((f) => f.type.startsWith('image/'))) return;
              e.preventDefault();
              photos.add(e.clipboardData.files);
            }}
            placeholder={t(window.innerWidth < 640 ? 'assistant.placeholderShort' : 'assistant.placeholder')}
            className={`field-sizing-content max-h-48 min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-2.5 outline-none dark:bg-transparent ${big ? 'sm:text-base' : ''}`}
          />
          <button type="button" className={quiet} aria-expanded={attaching} aria-label={t('assistant.attachments')} title={t('assistant.attachments')} onClick={() => setAttaching(!attaching)}>
            <Paperclip className="h-5 w-5" />
          </button>
          {/* The app of the phone has none: there, the keyboard's own dictation does it. */}
          {speechSupported() && (
            <button type="button" className={listening ? `${round} bg-red-600 text-white` : quiet} onClick={toggleVoice} aria-pressed={listening} aria-label={t(listening ? 'assistant.voiceStop' : 'assistant.voice')} title={t(listening ? 'assistant.voiceStop' : 'assistant.voice')}>
              {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>
          )}
          {onStop ? (
            <button type="button" className={`${round} bg-red-600 text-white hover:bg-red-700`} disabled={stopping} onClick={onStop} aria-label={t('assistant.cancel')} title={t('assistant.cancel')}>
              <Square className="h-4 w-4" />
            </button>
          ) : (
            <button type="submit" className={`${round} bg-brand-600 text-white hover:bg-brand-700`} disabled={nothing || uploading || sending} aria-label={t('assistant.send')} title={t('assistant.send')}>
              {sending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Send className="h-5 w-5" />}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
