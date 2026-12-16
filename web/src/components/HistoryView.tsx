import { useState } from 'react';
import { Check, Copy, Download, Eye, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { TransferHistoryEntry } from '../types/transfer';
import { formatBytes, TRANSPORT_SPECS } from '../utils/format';
import { PreviewTarget } from './MediaPreviewModal';

interface HistoryViewProps {
  entries: TransferHistoryEntry[];
  onClearHistory: () => void;
  onPreview: (target: PreviewTarget) => void;
  onGoToTransfer: () => void;
}

export function HistoryView({
  entries,
  onClearHistory,
  onPreview,
  onGoToTransfer,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'send' | 'receive'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = entries.filter((item) => {
    if (filter !== 'all' && item.direction !== filter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      item.fileName.toLowerCase().includes(q) ||
      item.peerName.toLowerCase().includes(q) ||
      (item.sha256 || '').toLowerCase().includes(q)
    );
  });

  const copyReceipt = async (item: TransferHistoryEntry) => {
    const receipt = [
      `SageSend Verified Receipt`,
      `File: ${item.fileName} (${formatBytes(item.fileSize)})`,
      `Direction: ${item.direction === 'send' ? 'Sent to' : 'Received from'} ${item.peerName}`,
      `Transport: ${TRANSPORT_SPECS[item.mode]?.label || item.mode}`,
      item.encrypted ? `Encryption: AES-256-GCM Zero-Knowledge E2EE` : `Encryption: Standard TLS/LAN`,
      item.sha256 ? `SHA-256: ${item.sha256}` : null,
      `Timestamp: ${new Date(item.completedAt).toISOString()}`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(receipt);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E2DDD2] dark:border-[#1F1F1E]">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#111110] dark:text-[#F5F1E8]">
            Verified Transfer Log
          </h1>
          <p className="text-sm text-[#6B675E] dark:text-[#9A958B] mt-1">
            Searchable local history of sent and received files with SHA-256 verification receipts.
          </p>
        </div>

        {entries.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#6B675E] dark:text-[#9A958B] hover:text-[#B91C1C] dark:hover:text-[#F87171] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Direction filter"
          className="inline-flex items-center p-1 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#EFEAE0] dark:bg-[#0A0A0A] self-start"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'send', label: 'Sent' },
              { id: 'receive', label: 'Received' },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000]'
                    : 'text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative flex-1 sm:max-w-xs">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#6B675E] dark:text-[#9A958B]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by file, peer, or SHA-256"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8] placeholder:text-[#9C968A] focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8]"
          />
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="p-12 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-center space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-[#111110] dark:text-[#F5F1E8]">
              No completed transfers recorded yet
            </h2>
            <p className="text-xs text-[#6B675E] dark:text-[#9A958B] max-w-md mx-auto">
              Once a transfer finishes and clears SHA-256 verification, its receipt is logged here for quick previews and re-downloads.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToTransfer}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] cursor-pointer"
          >
            <span>Start a Transfer</span>
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-8 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-center">
          <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
            No history entries match your current filter.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] divide-y divide-[#E2DDD2] dark:divide-[#1F1F1E]">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-[#F7F4ED]/60 dark:hover:bg-[#111110]/60 transition-colors"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[#111110] dark:text-[#F5F1E8] truncate max-w-md">
                    {item.fileName}
                  </span>
                  {item.encrypted && (
                    <span className="inline-flex items-center gap-1 text-xs text-[#15803D] dark:text-[#4ADE80]">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      E2EE
                    </span>
                  )}
                  {item.isBundle && (
                    <span className="text-xs text-[#6B675E] dark:text-[#9A958B]">· ZIP Bundle</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B675E] dark:text-[#9A958B] font-mono-tabular">
                  <span>{item.direction === 'send' ? `Sent to ${item.peerName}` : `From ${item.peerName}`}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(item.fileSize)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{TRANSPORT_SPECS[item.mode]?.shortLabel || item.mode}</span>
                  <span aria-hidden="true">·</span>
                  <span>{new Date(item.completedAt).toLocaleTimeString()}</span>
                </div>

                {item.sha256 && (
                  <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B] truncate">
                    SHA-256: {item.sha256}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => copyReceipt(item)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                >
                  {copiedId === item.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === item.id ? 'Copied Receipt' : 'Copy Receipt'}</span>
                </button>

                {item.downloadUrl && !item.isBundle && (
                  <button
                    type="button"
                    onClick={() =>
                      onPreview({
                        fileName: item.fileName,
                        fileSize: item.fileSize,
                        mimeType: item.mimeType,
                        downloadUrl: item.downloadUrl!,
                        encrypted: item.encrypted,
                        kdfSalt: item.kdfSalt,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview</span>
                  </button>
                )}

                {item.downloadUrl && !item.encrypted && (
                  <a
                    href={item.downloadUrl}
                    download={item.fileName}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
