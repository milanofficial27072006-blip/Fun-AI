import React from 'react';
import type { GameId } from './gameCatalog';

/** Crisp monochrome SVG thumbnails matching the FUN AI minimalist design language. */
export const GameThumbnail: React.FC<{ gameId: GameId; className?: string }> = ({
  gameId,
  className = 'h-full w-full',
}) => {
  switch (gameId) {
    case 'tictactoe':
      return (
        <svg viewBox="0 0 240 128" fill="none" className={className} aria-hidden="true">
          <rect width="240" height="128" className="fill-[#F5F5F5] dark:fill-[#1A1A1A]" />
          <g className="stroke-[#D4D4D4] dark:stroke-[#404040]" strokeWidth="2.5" strokeLinecap="round">
            <line x1="100" y1="22" x2="100" y2="106" />
            <line x1="140" y1="22" x2="140" y2="106" />
            <line x1="68" y1="50" x2="172" y2="50" />
            <line x1="68" y1="78" x2="172" y2="78" />
          </g>
          {/* Winning X diagonal */}
          <g className="stroke-[#171717] dark:stroke-[#F5F5F5]" strokeWidth="3.5" strokeLinecap="round">
            <line x1="77" y1="29" x2="91" y2="43" />
            <line x1="91" y1="29" x2="77" y2="43" />
            <line x1="113" y1="57" x2="127" y2="71" />
            <line x1="127" y1="57" x2="113" y2="71" />
            <line x1="149" y1="85" x2="163" y2="99" />
            <line x1="163" y1="85" x2="149" y2="99" />
          </g>
          <g className="stroke-[#737373] dark:stroke-[#A3A3A3]" strokeWidth="3">
            <circle cx="156" cy="36" r="8" />
            <circle cx="84" cy="64" r="8" />
          </g>
          <line
            x1="73"
            y1="25"
            x2="167"
            y2="103"
            className="stroke-[#171717]/25 dark:stroke-[#F5F5F5]/25"
            strokeWidth="2"
            strokeDasharray="4 4"
          />
        </svg>
      );

    case 'snake':
      return (
        <svg viewBox="0 0 240 128" fill="none" className={className} aria-hidden="true">
          <rect width="240" height="128" className="fill-[#F5F5F5] dark:fill-[#1A1A1A]" />
          <g className="stroke-[#E5E5E5] dark:stroke-[#262626]" strokeWidth="1">
            {[40, 64, 88, 112, 136, 160, 184, 200].map((x) => (
              <line key={x} x1={x} y1="16" x2={x} y2="112" />
            ))}
            {[16, 40, 64, 88, 112].map((y) => (
              <line key={y} x1="40" y1={y} x2="200" y2={y} />
            ))}
          </g>
          {/* Snake segments */}
          <rect x="64" y="64" width="22" height="22" rx="4" className="fill-[#737373]/40 dark:fill-[#737373]/60" />
          <rect x="88" y="64" width="22" height="22" rx="4" className="fill-[#525252] dark:fill-[#A3A3A3]" />
          <rect x="112" y="64" width="22" height="22" rx="4" className="fill-[#404040] dark:fill-[#D4D4D4]" />
          <rect x="112" y="40" width="22" height="22" rx="4" className="fill-[#262626] dark:fill-[#E5E5E5]" />
          <rect x="136" y="40" width="22" height="22" rx="5" className="fill-[#171717] dark:fill-[#FFFFFF]" />
          <circle cx="151" cy="48" r="2.2" className="fill-[#FFFFFF] dark:fill-[#171717]" />
          {/* Target food */}
          <circle cx="172" cy="75" r="7" className="fill-[#171717] dark:fill-[#F5F5F5]" />
          <circle cx="172" cy="75" r="11" className="stroke-[#171717]/20 dark:stroke-[#F5F5F5]/20" strokeWidth="1.5" />
        </svg>
      );

    case '2048':
      return (
        <svg viewBox="0 0 240 128" fill="none" className={className} aria-hidden="true">
          <rect width="240" height="128" className="fill-[#F5F5F5] dark:fill-[#1A1A1A]" />
          <rect x="64" y="14" width="112" height="100" rx="8" className="fill-[#E5E5E5] dark:fill-[#262626]" />
          {/* Top Row */}
          <rect x="72" y="22" width="44" height="38" rx="5" className="fill-[#FFFFFF] dark:fill-[#333333]" />
          <text x="94" y="47" textAnchor="middle" fontSize="15" fontWeight="700" className="fill-[#525252] dark:fill-[#E5E5E5]" fontFamily="IBM Plex Mono, monospace">
            64
          </text>
          <rect x="124" y="22" width="44" height="38" rx="5" className="fill-[#D4D4D4] dark:fill-[#404040]" />
          <text x="146" y="47" textAnchor="middle" fontSize="14" fontWeight="700" className="fill-[#171717] dark:fill-[#F5F5F5]" fontFamily="IBM Plex Mono, monospace">
            512
          </text>
          {/* Bottom Row */}
          <rect x="72" y="68" width="44" height="38" rx="5" className="fill-[#171717] dark:fill-[#F5F5F5]" />
          <text x="94" y="92" textAnchor="middle" fontSize="12" fontWeight="700" className="fill-[#FFFFFF] dark:fill-[#171717]" fontFamily="IBM Plex Mono, monospace">
            2048
          </text>
          <rect x="124" y="68" width="44" height="38" rx="5" className="fill-[#525252] dark:fill-[#A3A3A3]" />
          <text x="146" y="92" textAnchor="middle" fontSize="14" fontWeight="700" className="fill-[#FFFFFF] dark:fill-[#171717]" fontFamily="IBM Plex Mono, monospace">
            128
          </text>
        </svg>
      );

    case 'memory':
      return (
        <svg viewBox="0 0 240 128" fill="none" className={className} aria-hidden="true">
          <rect width="240" height="128" className="fill-[#F5F5F5] dark:fill-[#1A1A1A]" />
          {/* Card 1: Face down */}
          <rect x="52" y="22" width="38" height="38" rx="6" className="fill-[#171717] dark:fill-[#F5F5F5]" />
          <path d="M71 33L79 41L71 49L63 41Z" className="fill-[#FFFFFF]/30 dark:fill-[#171717]/30" />
          {/* Card 2: Revealed Star */}
          <rect x="101" y="22" width="38" height="38" rx="6" className="fill-[#FFFFFF] stroke-[#171717] dark:fill-[#0A0A0A] dark:stroke-[#F5F5F5]" strokeWidth="2" />
          <circle cx="120" cy="41" r="8" className="stroke-[#171717] dark:stroke-[#F5F5F5]" strokeWidth="2.5" />
          {/* Card 3: Face down */}
          <rect x="150" y="22" width="38" height="38" rx="6" className="fill-[#171717] dark:fill-[#F5F5F5]" />
          <path d="M169 33L177 41L169 49L161 41Z" className="fill-[#FFFFFF]/30 dark:fill-[#171717]/30" />
          {/* Bottom row */}
          <rect x="52" y="68" width="38" height="38" rx="6" className="fill-[#FFFFFF] stroke-[#171717] dark:fill-[#0A0A0A] dark:stroke-[#F5F5F5]" strokeWidth="2" />
          <circle cx="71" cy="87" r="8" className="stroke-[#171717] dark:stroke-[#F5F5F5]" strokeWidth="2.5" />
          <rect x="101" y="68" width="38" height="38" rx="6" className="fill-[#E5E5E5] dark:fill-[#2E2E2E]" />
          <rect x="150" y="68" width="38" height="38" rx="6" className="fill-[#E5E5E5] dark:fill-[#2E2E2E]" />
        </svg>
      );

    case 'rps':
      return (
        <svg viewBox="0 0 240 128" fill="none" className={className} aria-hidden="true">
          <rect width="240" height="128" className="fill-[#F5F5F5] dark:fill-[#1A1A1A]" />
          {/* Rock tile */}
          <rect x="44" y="34" width="46" height="60" rx="8" className="fill-[#FFFFFF] stroke-[#D4D4D4] dark:fill-[#0A0A0A] dark:stroke-[#404040]" strokeWidth="1.5" />
          <circle cx="67" cy="64" r="11" className="fill-[#171717] dark:fill-[#F5F5F5]" />
          {/* Paper tile */}
          <rect x="97" y="28" width="46" height="72" rx="8" className="fill-[#171717] dark:fill-[#F5F5F5]" />
          <rect x="108" y="48" width="24" height="30" rx="3" className="stroke-[#FFFFFF] dark:stroke-[#171717]" strokeWidth="2.2" />
          {/* Scissors tile */}
          <rect x="150" y="34" width="46" height="60" rx="8" className="fill-[#FFFFFF] stroke-[#D4D4D4] dark:fill-[#0A0A0A] dark:stroke-[#404040]" strokeWidth="1.5" />
          <g className="stroke-[#171717] dark:stroke-[#F5F5F5]" strokeWidth="2.2" strokeLinecap="round">
            <line x1="164" y1="52" x2="182" y2="74" />
            <line x1="182" y1="52" x2="164" y2="74" />
            <circle cx="164" cy="76" r="4" />
            <circle cx="182" cy="76" r="4" />
          </g>
        </svg>
      );

    case 'guess':
      return (
        <svg viewBox="0 0 240 128" fill="none" className={className} aria-hidden="true">
          <rect width="240" height="128" className="fill-[#F5F5F5] dark:fill-[#1A1A1A]" />
          {/* Range bar */}
          <line x1="48" y1="88" x2="192" y2="88" className="stroke-[#D4D4D4] dark:stroke-[#404040]" strokeWidth="4" strokeLinecap="round" />
          <line x1="94" y1="88" x2="156" y2="88" className="stroke-[#171717] dark:stroke-[#F5F5F5]" strokeWidth="4" strokeLinecap="round" />
          <circle cx="128" cy="88" r="6" className="fill-[#171717] dark:fill-[#F5F5F5]" />
          {/* Question Badge */}
          <rect x="92" y="24" width="56" height="44" rx="8" className="fill-[#171717] dark:fill-[#F5F5F5]" />
          <text
            x="120"
            y="55"
            textAnchor="middle"
            fontSize="24"
            fontWeight="700"
            className="fill-[#FFFFFF] dark:fill-[#171717]"
            fontFamily="IBM Plex Mono, monospace"
          >
            ?
          </text>
          <text x="48" y="106" textAnchor="middle" fontSize="10" className="fill-[#737373]" fontFamily="IBM Plex Mono, monospace">
            1
          </text>
          <text x="192" y="106" textAnchor="middle" fontSize="10" className="fill-[#737373]" fontFamily="IBM Plex Mono, monospace">
            100
          </text>
        </svg>
      );
  }
};
