import { motion, AnimatePresence } from 'motion/react';
import { Check, ShieldCheck, X } from 'lucide-react';
import { IncomingPairRequest, PairingMode } from '../types/transfer';

interface IncomingPairModalProps {
  request: IncomingPairRequest | null;
  onAccept: (req: IncomingPairRequest) => void;
  onDecline: (req: IncomingPairRequest) => void;
}

const PAIRING_MODE_LABELS: Record<PairingMode, string> = {
  'qr-code': 'QR & Code',
  bluetooth: 'Bluetooth Proximity',
  'hotspot-lan': 'Private Hotspot LAN',
};

export function IncomingPairModal({ request, onAccept, onDecline }: IncomingPairModalProps) {
  if (!request) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-[#000000]/50 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md rounded-2xl border border-[#E2DDD2] dark:border-[#262624] bg-[#FAF8F3] dark:bg-[#0A0A0A] p-6 space-y-5 shadow-xl"
        >
          <div className="space-y-1">
            <div className="text-xs text-[#6B675E] dark:text-[#9A958B]">
              {PAIRING_MODE_LABELS[request.pairingMode] || 'Device'} Pairing Request · {request.fromPlatform}
            </div>
            <h3 className="font-display text-xl font-semibold text-[#111110] dark:text-[#F5F1E8]">
              Pair with {request.fromName}?
            </h3>
            <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
              Pairing lets this device discover you even in Contacts-Only mode and send direct drops.
            </p>
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000]">
            <div className="flex items-center gap-2 text-xs text-[#6B675E] dark:text-[#9A958B]">
              <ShieldCheck className="w-4 h-4 text-[#111110] dark:text-[#F5F1E8]" />
              <span>Requester Pair Code</span>
            </div>
            <span className="font-mono-tabular text-sm font-semibold tracking-widest text-[#111110] dark:text-[#F5F1E8]">
              {request.fromPairCode.slice(0, 3)} {request.fromPairCode.slice(3)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onDecline(request)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Decline</span>
            </button>
            <button
              type="button"
              onClick={() => onAccept(request)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] hover:opacity-90 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Confirm Pair</span>
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
