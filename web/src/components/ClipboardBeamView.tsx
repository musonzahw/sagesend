import { useState } from 'react';
import { motion } from 'motion/react';
import { Check, ClipboardPaste, Copy, Send, Trash2 } from 'lucide-react';
import { ClipboardItem, PeerDevice } from '../types/transfer';

interface ClipboardBeamViewProps {
  localDeviceId: string;
  peers: PeerDevice[];
  items: ClipboardItem[];
  onBeamText: (targetPeerId: string, text: string) => void;
  onClearItems: () => void;
}

export function ClipboardBeamView({
  localDeviceId,
  peers,
  items,
  onBeamText,
  onClearItems,
}: ClipboardBeamViewProps) {
  const remotePeers = peers.filter((p) => p.id !== localDeviceId);
  const [selectedPeerId, setSelectedPeerId] = useState<string>(remotePeers[0]?.id || '');
  const [draft, setDraft] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const effectiveTarget = remotePeers.some((p) => p.id === selectedPeerId)
    ? selectedPeerId
    : remotePeers[0]?.id || '';

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setDraft(text);
    } catch {
      // Clipboard read permission denied or unsupported
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || !effectiveTarget) return;
    onBeamText(effectiveTarget, draft.trim());
    setDraft('');
  };

  const handleCopyItem = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-8">
      <div className="pb-6 border-b border-[#E2DDD2] dark:border-[#1F1F1E]">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-[#111110] dark:text-[#F5F1E8]">
          Instant Clipboard Beam
        </h1>
        <p className="text-sm text-[#6B675E] dark:text-[#9A958B] mt-1">
          Push URLs, secrets, terminal commands, or notes directly to any paired device over the live channel.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSend}
          className="lg:col-span-5 p-6 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#111110] dark:text-[#F5F1E8]">
              Send Snippet
            </h2>
            <button
              type="button"
              onClick={handlePaste}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Paste</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6B675E] dark:text-[#9A958B] mb-1.5">
              Target Device
            </label>
            <select
              value={effectiveTarget}
              onChange={(e) => setSelectedPeerId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] text-[#111110] dark:text-[#F5F1E8] focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8]"
            >
              {remotePeers.length === 0 ? (
                <option value="">No paired peers online</option>
              ) : (
                remotePeers.map((peer) => (
                  <option key={peer.id} value={peer.id}>
                    {peer.name} ({peer.platform})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6B675E] dark:text-[#9A958B] mb-1.5">
              Text, URL, or Code
            </label>
            <textarea
              rows={5}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Paste a URL, Wi-Fi password, or terminal snippet to beam instantly..."
              className="w-full p-3.5 text-xs rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] text-[#111110] dark:text-[#F5F1E8] placeholder:text-[#9C968A] focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8] font-mono-tabular resize-none"
            />
          </div>

          <motion.button
            type="submit"
            whileTap={{ scale: 0.985 }}
            disabled={!effectiveTarget || !draft.trim()}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-[#0B0B0A] text-[#F7F4ED] hover:bg-[#232320] dark:bg-[#F5F1E8] dark:text-[#000000] dark:hover:bg-[#E7E0D0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <Send className="w-4 h-4" />
            <span>Beam to Device</span>
          </motion.button>
        </form>

        <div className="lg:col-span-7 p-6 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#111110] dark:text-[#F5F1E8]">
              Clipboard History
            </h2>
            {items.length > 0 && (
              <button
                type="button"
                onClick={onClearItems}
                className="inline-flex items-center gap-1.5 text-xs text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-[#E2DDD2] dark:border-[#1F1F1E] rounded-xl">
              <p className="text-sm font-medium text-[#111110] dark:text-[#F5F1E8]">
                No beamed snippets yet
              </p>
              <p className="text-xs text-[#6B675E] dark:text-[#9A958B] mt-1">
                Open a paired tab or connect another device on the network to exchange clipboard items instantaneously.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-[#6B675E] dark:text-[#9A958B]">
                    <span>
                      {item.direction === 'sent' ? `Sent to ${item.fromName}` : `Received from ${item.fromName}`} · {item.fromPlatform}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyItem(item.text, item.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                    >
                      {copiedId === item.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedId === item.id ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre className="text-xs font-mono-tabular text-[#111110] dark:text-[#F5F1E8] whitespace-pre-wrap break-all">
                    {item.text}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
