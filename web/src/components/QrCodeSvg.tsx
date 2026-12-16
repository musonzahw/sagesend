import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeSvgProps {
  value: string;
  isDark: boolean;
  size?: number;
}

export function QrCodeSvg({ value, isDark, size = 160 }: QrCodeSvgProps) {
  const [svgMarkup, setSvgMarkup] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toString(value, {
      type: 'svg',
      margin: 1,
      width: size,
      color: {
        dark: isDark ? '#F5F1E8' : '#111110',
        light: isDark ? '#0A0A0A' : '#FAF8F3',
      },
    })
      .then((svg) => {
        if (active) setSvgMarkup(svg);
      })
      .catch(() => {
        if (active) setSvgMarkup('');
      });

    return () => {
      active = false;
    };
  }, [value, isDark, size]);

  if (!svgMarkup) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-xs text-[#6B675E] dark:text-[#9A958B]"
      >
        Generating QR
      </div>
    );
  }

  return (
    <div
      style={{ width: size, height: size }}
      className="rounded-xl overflow-hidden border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] shrink-0"
      aria-label={`QR code for ${value}`}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
}
