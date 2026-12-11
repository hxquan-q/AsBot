import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, ImagePlus, SquarePen, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import '@/styles/github-markdown.css';
import { ChatClient, ChatError } from './client';
import type { ChatMessage, Session } from './protocol';
import styles from './embed-chat.module.css';
import { PersonalKnowledgePanel } from './personal-knowledge';

type Phase =
  | { name: 'connecting' }
  | { name: 'ready'; session: Session }
  | { name: 'blocked'; reason: ChatError['code'] | 'not_embedded' };

/** What went wrong with the last action, and whether refreshing can help. */
type Notice = { text: string; refresh?: boolean };

const BLOCKED_TEXT: Record<string, string> = {
  not_embedded: 'embedChat.notEmbedded',
  no_token: 'embedChat.noToken',
  unauthorized: 'embedChat.signedOut',
  not_assigned: 'embedChat.notAssigned',
  unavailable: 'embedChat.botUnavailable',
};

const SEND_ERROR_TEXT: Record<string, string> = {
  grant_required: 'embedChat.knowledgeError',
  unauthorized: 'embedChat.signedOut',
  not_assigned: 'embedChat.notAssigned',
  no_token: 'embedChat.noToken',
  unavailable: 'embedChat.botUnavailable',
  too_large: 'embedChat.tooLong',
  invalid_image: 'embedChat.invalidImage',
};

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const errorCode = (error: unknown) =>
  error instanceof ChatError ? error.code : 'failed';

/**
 * Chat page a business system embeds in an iframe: `/embed/chat/<bot_uuid>`.
 *
 * It signs nobody in. The embedding page answers the chat's token requests
 * with the token of its own signed-in user (see `protocol.ts`). The appearance
 * (`?theme=dark`) is applied in `main.tsx`, before any page renders.
 */
export default function EmbedChatPage() {
  const { botUuid } = useParams();
  const [params] = useSearchParams();
  const { t } = useTranslation();
  const linksToHost = params.get('links') === 'host';
  const embedded = window.parent !== window;

  const [client, setClient] = useState<ChatClient | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>(
    embedded
      ? { name: 'connecting' }
      : { name: 'blocked', reason: 'not_embedded' },
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [image, setImage] = useState<string>();
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileVersion = useRef(0);
  function clearImage() {
    fileVersion.current++;
    setImage(undefined);
    setReading(false);
  }
  function chooseImage(file?: File) {
    if (!file) return;
    clearImage();
    if (!IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
      setNotice({ text: 'embedChat.invalidImage' });
      return;
    }
    const version = fileVersion.current;
    setReading(true);
    setNotice(null);
    const reader = new FileReader();
    reader.onloadend = () => {
      if (version !== fileVersion.current) return;
      setReading(false);
      if (typeof reader.result === 'string') setImage(reader.result);
      else setNotice({ text: 'embedChat.invalidImage' });
    };
    reader.readAsDataURL(file);
  }
  const [library, setLibrary] = useState('');
  const [modelAnswer, setModelAnswer] = useState(false);
  useEffect(() => {
    setModelAnswer(false);
    if (!library) return;
    // A personal library question carries no image.
    fileVersion.current++;
    setImage(undefined);
    setReading(false);
  }, [library, client]);
  const [replying, setReplying] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // Follow new text only while the reader is at the bottom of the conversation.
  const following = useRef(true);

  useEffect(() => {
    if (!embedded || !botUuid) return;
    const created = new ChatClient(botUuid, window.parent);
    setClient(created);
    return () => created.close();
  }, [botUuid, embedded]);

  useEffect(() => {
    if (!client) return;
    let current = true;
    setPhase({ name: 'connecting' });
    client
      .session()
      .then(async (session) => ({ session, history: await client.history() }))
      .then(
        ({ session, history }) => {
          if (!current) return;
          setMessages(history);
          setPhase({ name: 'ready', session });
        },
        (error) => {
          if (current) setPhase({ name: 'blocked', reason: errorCode(error) });
        },
      );
    return () => {
      current = false;
    };
  }, [client, attempt]);

  useEffect(() => {
    const element = scroller.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [messages, replying, notice]);

  useEffect(() => {
    const element = input.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
  }, [draft]);

  async function send() {
    const text = draft.trim();
    if (!client || (library ? !text : !text && !image) || replying || reading)
      return;
    const localId = `local-${Date.now()}`;
    setDraft('');
    clearImage();
    setNotice(null);
    setReplying(true);
    following.current = true;
    setMessages((list) => [
      ...list,
      { id: localId, role: 'user', text, image },
    ]);

    let accepted = false;
    let replied = false;
    let ended = false;
    try {
      for await (const { event, data } of client.send(
        text,
        library ? undefined : image,
        library,
        modelAnswer,
      )) {
        if (event === 'accepted') {
          accepted = true;
        } else if (event === 'reply') {
          replied = true;
          // `text` is the whole reply so far: replace the bubble it belongs to.
          setMessages((list) => {
            const reply: ChatMessage = {
              id: data.reply_id,
              role: 'assistant',
              text: data.text,
              excerpt: Boolean(library),
            };
            return list.some((message) => message.id === reply.id)
              ? list.map((message) =>
                  message.id === reply.id ? reply : message,
                )
              : [...list, reply];
          });
        } else {
          ended = true;
          if (event === 'error') {
            setNotice({
              text:
                data.code === 'runner_upgrade'
                  ? 'embedChat.runnerUpgrade'
                  : data.code === 'grant_required'
                    ? 'embedChat.knowledgeError'
                    : data.code === 'timeout'
                      ? 'embedChat.replyTimeout'
                      : 'embedChat.replyFailed',
            });
          } else if (!replied) {
            setNotice({ text: 'embedChat.noReply' });
          }
        }
      }
      // The stream closed without saying it was done: the answer is still
      // being written and will be in the conversation history.
      if (!ended) setNotice({ text: 'embedChat.disconnected', refresh: true });
    } catch (error) {
      if (accepted) {
        setNotice({ text: 'embedChat.disconnected', refresh: true });
      } else {
        // The message never reached the bot: give the text back.
        setMessages((list) => list.filter((message) => message.id !== localId));
        setDraft(text);
        setImage(image);
        setNotice({
          text: SEND_ERROR_TEXT[errorCode(error)] ?? 'embedChat.requestFailed',
        });
      }
    } finally {
      setReplying(false);
    }
  }

  /** Read the conversation again: a reply the stream lost is kept there. */
  async function refresh() {
    if (!client) return;
    try {
      const history = await client.history();
      following.current = true;
      setMessages(history);
      // Until the reply has arrived, the offer to refresh stays.
      if (history.at(-1)?.role === 'assistant') setNotice(null);
    } catch (error) {
      setNotice({
        text: SEND_ERROR_TEXT[errorCode(error)] ?? 'embedChat.requestFailed',
        refresh: true,
      });
    }
  }

  async function startOver() {
    if (!client) return;
    try {
      await client.reset();
      setMessages([]);
      setNotice(null);
    } catch (error) {
      const code = errorCode(error);
      setNotice({
        text:
          code === 'busy'
            ? 'embedChat.busy'
            : (SEND_ERROR_TEXT[code] ?? 'embedChat.requestFailed'),
      });
    }
  }

  if (phase.name !== 'ready') {
    const blocked = phase.name === 'blocked';
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-background px-6 text-center text-sm text-muted-foreground">
        <p className="max-w-sm">
          {t(
            blocked
              ? (BLOCKED_TEXT[phase.reason] ?? 'embedChat.loadFailed')
              : 'embedChat.connecting',
          )}
        </p>
        {blocked && phase.reason !== 'not_embedded' && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAttempt((count) => count + 1)}
          >
            {t('embedChat.retry')}
          </Button>
        )}
      </div>
    );
  }

  const { session } = phase;
  // Nothing of the answer is on screen yet.
  const working = replying && messages.at(-1)?.role === 'user';

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b px-4">
        <h1 className="truncate text-sm font-medium">{session.bot.name}</h1>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          disabled={replying || messages.length === 0}
          onClick={startOver}
        >
          <SquarePen />
          {t('embedChat.newChat')}
        </Button>
      </header>

      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(event) => {
          const element = event.currentTarget;
          following.current =
            element.scrollHeight - element.scrollTop - element.clientHeight <
            80;
        }}
      >
        <div className="mx-auto flex min-h-full max-w-3xl flex-col gap-5 px-4 py-5">
          {messages.length === 0 && (
            <div className="m-auto text-center">
              <p className="text-lg font-medium">
                {t('embedChat.greeting', { name: session.user.name })}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {t('embedChat.greetingHint')}
              </p>
            </div>
          )}
          {messages.map((message) =>
            message.role === 'user' ? (
              <div
                key={message.id}
                className="ml-auto flex max-w-[85%] flex-col gap-1.5 whitespace-pre-wrap rounded-2xl bg-muted px-3.5 py-2 text-sm leading-relaxed [overflow-wrap:anywhere]"
              >
                {message.image && (
                  <img
                    src={message.image}
                    alt={t('embedChat.image')}
                    className="max-h-52 max-w-full self-end rounded-md object-contain"
                  />
                )}
                {message.text && <span>{message.text}</span>}
              </div>
            ) : message.excerpt ? (
              <div key={message.id} className="whitespace-pre-wrap break-words">
                {message.text}
              </div>
            ) : (
              <div key={message.id} className={`markdown-body ${styles.reply}`}>
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    ul: ({ children }) => (
                      <ul className="list-disc">{children}</ul>
                    ),
                    ol: ({ children }) => (
                      <ol className="list-decimal">{children}</ol>
                    ),
                    // A reply is written by a model that read business data.
                    // An image address it was tricked into writing would send
                    // that data out as soon as the reply is shown.
                    img: () => null,
                    a: ({ href, children }) => (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(event) => {
                          if (!linksToHost || !client) return;
                          event.preventDefault();
                          client.openLink(event.currentTarget.href);
                        }}
                      >
                        {children}
                      </a>
                    ),
                  }}
                >
                  {message.text}
                </ReactMarkdown>
              </div>
            ),
          )}
          {working && (
            <div
              className={`flex items-center gap-1 py-2 ${styles.working}`}
              role="status"
              aria-label={t('embedChat.working')}
            >
              <span />
              <span />
              <span />
            </div>
          )}
        </div>
      </div>

      <footer className="shrink-0 px-4 pb-4">
        <div className="mx-auto max-w-3xl">
          {client && session.personal_knowledge && (
            <PersonalKnowledgePanel
              key={session.user.id + botUuid}
              client={client}
              selected={library}
              onSelect={setLibrary}
            />
          )}
          {session.knowledge_answer && library && (
            <label className="mb-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={modelAnswer}
                onChange={(e) => setModelAnswer(e.target.checked)}
              />
              {t('embedChat.knowledgeModelConsent')}
            </label>
          )}
          {notice && (
            <div
              className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
              role="alert"
            >
              <span>{t(notice.text)}</span>
              {notice.refresh && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 shrink-0"
                  onClick={refresh}
                >
                  {t('embedChat.refresh')}
                </Button>
              )}
            </div>
          )}
          {image && (
            <div className="mb-2 flex items-start gap-1">
              <img
                src={image}
                alt={t('embedChat.image')}
                className="max-h-24 max-w-36 rounded-md object-contain"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={clearImage}
                aria-label={t('embedChat.removeImage')}
              >
                <X />
              </Button>
            </div>
          )}
          <form
            className={`flex items-end gap-2 rounded-2xl py-2 pl-4 pr-2 ${styles.composer}`}
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <input
              ref={fileInput}
              type="file"
              accept={IMAGE_TYPES.join(',')}
              hidden
              onChange={(event) => {
                chooseImage(event.currentTarget.files?.[0]);
                event.currentTarget.value = '';
              }}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="shrink-0"
              aria-label={t('embedChat.attachImage')}
              onClick={() => fileInput.current?.click()}
            >
              <ImagePlus />
            </Button>
            <textarea
              ref={input}
              rows={1}
              value={draft}
              autoFocus
              placeholder={t('embedChat.placeholder')}
              className="min-h-8 flex-1 resize-none bg-transparent py-1 text-sm leading-6 outline-none placeholder:text-muted-foreground"
              onChange={(event) => setDraft(event.target.value)}
              onPaste={(event) => {
                // Cells copied from a spreadsheet also bring a picture of
                // themselves: text on the clipboard wins.
                const file = event.clipboardData.files[0];
                if (
                  !file?.type.startsWith('image/') ||
                  event.clipboardData.getData('text/plain')
                )
                  return;
                event.preventDefault();
                chooseImage(file);
              }}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  send();
                }
              }}
            />
            <Button
              type="submit"
              size="icon"
              className="size-8 shrink-0 rounded-full"
              disabled={replying || reading || (!draft.trim() && !image)}
              aria-label={t('embedChat.send')}
            >
              <ArrowUp />
            </Button>
          </form>
        </div>
      </footer>
    </div>
  );
}
