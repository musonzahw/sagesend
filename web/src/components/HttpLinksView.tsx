import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Eye, Lock, RefreshCw, ShieldCheck, Terminal, Trash2 } from 'lucide-react';
import { NetworkInfo, ShareLinkRecord } from '../types/transfer';
import { formatBytes, TRANSPORT_SPECS } from '../utils/format';
import { QrCodeSvg } from './QrCodeSvg';
import { PreviewTarget } from './MediaPreviewModal';

interface HttpLinksViewProps {
  isDark: boolean;
  links: ShareLinkRecord[];
  networkInfo: NetworkInfo | null;
  onRefresh: () => void;
  onRevoke: (token: string) => void;
  onPreview: (target: PreviewTarget) => void;
  onGoToTransfer: () => void;
}

export function HttpLinksView({
  isDark,
  links,
  networkInfo,
  onRefresh,
  onRevoke,
  onPreview,
  onGoToTransfer,
}: HttpLinksViewProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savingToken, setSavingToken] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const saveLinkToFolder = async (link: ShareLinkRecord) => {
    const desktop = window.sagesendDesktop;
    if (!desktop) return;

    const downloadUrl = new URL(link.downloadPath, window.location.origin);
    if (link.hasPin) {
      const pin = window.prompt(`Enter the transfer PIN for ${link.fileName}`);
      if (pin === null) return;
      downloadUrl.searchParams.set('pin', pin);
    }

    setSavingToken(link.token);
    setSaveNotice(null);
    try {
      const result = await desktop.saveToFolder({
        url: downloadUrl.toString(),
        fileName: link.fileName,
      });
      setSaveNotice(
        result.canceled
          ? 'Save cancelled.'
          : `Saved ${link.encrypted ? 'encrypted ' : ''}${result.fileName || link.fileName} to the selected folder.`,
      );
    } catch (error) {
      setSaveNotice(
        error instanceof Error ? error.message : 'Could not save this file.',
      );
    } finally {
      setSavingToken(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E2DDD2] dark:border-[#1F1F1E]">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#111110] dark:text-[#F5F1E8]">
            Local HTTP URL Vault
          </h1>
          <p className="text-sm text-[#6B675E] dark:text-[#9A958B] mt-1">
            Zero-install browser and CLI HTTP download links with byte-range resume support and QR codes.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#121212] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Links</span>
        </button>
      </div>

      {/* Host / LAN Addresses Summary */}
      {networkInfo && (
        <div className="p-4 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
              Active HTTP Listener Interfaces
            </div>
            <div className="text-xs text-[#6B675E] dark:text-[#9A958B]">
              Devices on the same Wi-Fi or LAN can fetch files directly via these base URLs.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono-tabular text-xs text-[#111110] dark:text-[#F5F1E8]">
            <span>{window.location.origin}</span>
            {networkInfo.lanUrls.map((lan) => (
              <span key={lan} className="text-[#6B675E] dark:text-[#9A958B]">
                · {lan}
              </span>
            ))}
          </div>
        </div>
      )}

      {links.length === 0 ? (
        <div className="p-12 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-center space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-[#111110] dark:text-[#F5F1E8]">
              No active HTTP share links
            </h2>
            <p className="text-xs text-[#6B675E] dark:text-[#9A958B] max-w-md mx-auto">
              Upload a file in the Transfer workspace to generate a resumable local HTTP URL, QR code, and curl snippet.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToTransfer}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] cursor-pointer"
          >
            <span>Go to Transfer Workspace</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {saveNotice && (
            <p className="text-sm text-[#6B675E] dark:text-[#9A958B]" role="status">
              {saveNotice}
            </p>
          )}
          {links.map((link) => {
            const fullUrl = `${window.location.origin}${link.downloadPath}`;
            const lanUrl = networkInfo?.lanUrls?.[0] ? `${networkInfo.lanUrls[0]}${link.downloadPath}` : null;
            const remainingMins = Math.max(0, Math.round((link.expiresAt - Date.now()) / 60000));
            const curlCmd = `curl -L -O "${fullUrl}"`;

            return (
              <div
                key={link.token}
                className="p-5 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] flex flex-col md:flex-row gap-5 items-start"
              >
                <QrCodeSvg value={fullUrl} isDark={isDark} size={136} />

                <div className="flex-1 min-w-0 space-y-3 w-full">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-[#111110] dark:text-[#F5F1E8] truncate">
                          {link.fileName}
                        </h3>
                        {link.hasPin && (
                          <span className="inline-flex items-center gap-1 text-xs text-[#B45309] dark:text-[#FBBF24]">
                            <Lock className="w-3 h-3" />
                            PIN Protected
                          </span>
                        )}
                        {link.encrypted && (
                          <span className="inline-flex items-center gap-1 text-xs text-[#15803D] dark:text-[#4ADE80]">
                            <ShieldCheck className="w-3 h-3" />
                            AES-256-GCM
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B675E] dark:text-[#9A958B] font-mono-tabular mt-0.5">
                        <span>{formatBytes(link.fileSize)}</span>
                        {link.isBundle && link.bundleFileCount && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{link.bundleFileCount} files streaming .zip</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{TRANSPORT_SPECS[link.mode]?.label || link.mode}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {link.downloadCount}/{link.maxDownloads} downloads
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Expires in {remainingMins}m</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!link.isBundle && (
                        <button
                          type="button"
                          onClick={() =>
                            onPreview({
                              fileName: link.fileName,
                              fileSize: link.fileSize,
                              mimeType: link.mimeType,
                              downloadUrl: link.downloadPath,
                              encrypted: link.encrypted,
                              kdfSalt: link.kdfSalt,
                              hasPin: link.hasPin,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{link.encrypted ? 'Decrypt' : 'Preview'}</span>
                        </button>
                      )}
                      {window.sagesendDesktop ? (
                        <button
                          type="button"
                          onClick={() => void saveLinkToFolder(link)}
                          disabled={savingToken === link.token}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] hover:opacity-90 transition-opacity disabled:opacity-60"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>
                            {savingToken === link.token
                              ? 'Saving…'
                              : link.encrypted
                                ? 'Save encrypted file'
                                : 'Save to folder'}
                          </span>
                        </button>
                      ) : (
                        <a
                          href={link.downloadPath}
                          download={link.fileName}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] hover:opacity-90 transition-opacity"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onRevoke(link.token)}
                        aria-label={`Revoke ${link.fileName}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#6B675E] dark:text-[#9A958B] hover:text-[#B91C1C] dark:hover:text-[#F87171] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Revoke</span>
                      </button>
                    </div>
                  </div>

                  {/* Direct URL Row */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000]">
                    <span className="font-mono-tabular text-xs text-[#111110] dark:text-[#F5F1E8] truncate">
                      {fullUrl}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyText(fullUrl, `url-${link.token}`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                      >
                        {copiedKey === `url-${link.token}` ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedKey === `url-${link.token}` ? 'Copied' : 'Copy URL'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(curlCmd, `curl-${link.token}`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                      >
                        <Terminal className="w-3 h-3" />
                        <span>{copiedKey === `curl-${link.token}` ? 'Copied curl' : 'Copy curl'}</span>
                      </button>
                      <a
                        href={link.downloadPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414]"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open</span>
                      </a>
                    </div>
                  </div>

                  {lanUrl && (
                    <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B] truncate">
                      Private LAN endpoint: {lanUrl}
                    </div>
                  )}
                  {link.sha256Actual && (
                    <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B] truncate">
                      SHA-256: {link.sha256Actual}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
