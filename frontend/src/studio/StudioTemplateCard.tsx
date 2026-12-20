import { ArrowRight } from 'lucide-react';
import sketch from './template-fixtures/checkout-whiteboard.png?inline';
import type { StudioTemplateInfo } from './template-catalog';
import './template-card.css';

export function StudioTemplateCard({
  template,
  selected,
  select,
}: {
  template: StudioTemplateInfo;
  selected: boolean;
  select: () => void;
}) {
  return (
    <button
      type="button"
      className={`template-option studio-template-card${selected ? ' selected' : ''}`}
      aria-pressed={selected}
      onClick={select}
    >
      <div className="studio-template-artwork" data-example={template.key} aria-hidden="true">
        {template.key === 'studio-whiteboard' && <img src={sketch} alt="" />}
        {template.key === 'studio-queue' && (
          <div className="studio-template-queue">
            <div className="studio-template-queue-items" />
            <ArrowRight size={17} />
            <div className="studio-template-queue-server" />
          </div>
        )}
        {template.key === 'studio-countdown' && <div className="studio-template-countdown">3</div>}
        {template.key === 'studio-quiz' && <div className="studio-template-countdown">6 × 7</div>}
        {template.key === 'studio-slider' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none">
            <rect x="3" y="2" width="118" height="39" rx="4" fill="#143e49" />
            <circle cx="62" cy="23" r="13" fill="#ffce62" />
            <path fill="#236575" d="M3 28h118v9q0 4-4 4H7q-4 0-4-4Z" />
            <path stroke="#ffce62" strokeWidth="1.5" d="M50 31h24m-17 4h12" />
            <path stroke="currentColor" strokeLinecap="round" strokeWidth="3" d="M15 54h94" />
            <circle
              cx="72"
              cy="54"
              r="7"
              stroke="var(--surface)"
              strokeWidth="2"
              fill="currentColor"
            />
          </svg>
        )}
        {template.key === 'studio-headline' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none">
            <rect x="3" y="3" width="118" height="60" rx="4" fill="#fffcf4" stroke="#92b6ac" />
            <path stroke="#153942" strokeWidth="2" d="M10 10h104M10 16h31M10 52h97" />
            <path stroke="#adbbb9" d="M10 21h104M10 45h104" />
            <circle cx="102" cy="32" r="7" fill="#ed9a36" />
            <path stroke="#19786c" strokeWidth="2" d="M92 36h20m-16 4h12" />
            <rect x="20" y="26" width="30" height="14" rx="1" fill="#f8dabb" />
            <path stroke="#153942" strokeWidth="4" d="M10 33h6" />
            <path stroke="#b74317" strokeWidth="5" d="M23 33h24" />
            <path stroke="#137466" strokeWidth="5" d="M54 33h31" />
          </svg>
        )}
        {template.key === 'studio-matte' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none" aria-hidden="true">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#eef4f3" />
            <path d="M37 9H107Q114 9 114 16V50Q114 57 107 57H37V43H72V23H37Z" fill="#284456" />
            {['#2764d7', '#f38a27', '#11a673'].map((fill, i) => (
              <circle key={fill} cx={15 + i * 8} cy={33} r={5} fill={fill} stroke="#fff" />
            ))}
            <circle cx="54" cy="33" r="7" fill="#2764d7" stroke="#fff" strokeWidth="2" />
          </svg>
        )}
        {template.key === 'studio-orbit-lights' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none" aria-hidden="true">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#070e24" />
            <circle cx="62" cy="33" r="28" stroke="#b69568" strokeDasharray="2 2" />
            <path d="M12 33H32M92 33H112" stroke="#b69568" />
            <circle cx="62" cy="24" r="14" fill="#fa1930" />
            <g style={{ mixBlendMode: 'screen' }}>
              <circle cx="70" cy="38" r="14" fill="#09e970" />
            </g>
            <circle cx="54" cy="38" r="14" fill="#2148ff" style={{ mixBlendMode: 'screen' }} />
          </svg>
        )}
        {template.key === 'studio-light-trails' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none" aria-hidden="true">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#071427" />
            <circle cx="40" cy="33" r="27" stroke="#90afbf" strokeDasharray="1 3" />
            {Array.from({ length: 7 }, (_, index) => (
              <g key={index} transform={`rotate(${(360 * index) / 7} 40 33)`}>
                <ellipse cx="40" cy="19" rx="6" ry="10" stroke="#50ecd9" strokeWidth="1.5" />
                <path d="M40 33Q31 20 34 19Q41 21 40 33" stroke="#ffa464" strokeWidth="1.5" />
              </g>
            ))}
            <path
              d="M77 23Q86 7 92 22T107 21"
              stroke="#97f985"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <circle cx="82" cy="44" r="5" fill="#97f985" stroke="#f1ffe2" />
            <rect x="96" y="39" width="14" height="10" rx="2" fill="#fcb7b7" />
          </svg>
        )}
        {template.key === 'studio-semaphore' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none" aria-hidden="true">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#a2cfd2" />
            <circle cx="97" cy="19" r="11" fill="#fff0ba" />
            <path d="M3 47L33 32L55 39L77 21L121 40V61H3Z" fill="#43727b" />
            <path d="M3 58H121M26 26V58M69 37V58" stroke="#173542" strokeWidth="5" />
            {['translate(26 26) rotate(-30)', 'translate(69 37) scale(.8)'].map((transform) => (
              <g transform={transform} key={transform}>
                <path d="M0 -4H35V4H0Z" fill="#ed5b33" stroke="#163340" />
                <path d="M22 -3.5V3.5M28 -3.5V3.5" stroke="#ffedc5" strokeWidth="4" />
                <circle r="4" fill="#ffc365" stroke="#183441" strokeWidth="3" />
              </g>
            ))}
          </svg>
        )}
        {template.key === 'studio-minimap' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none" aria-hidden="true">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#f8f6ed" />
            {['translate(10 23) scale(.5)', 'translate(50 11)'].map((transform) => (
              <g key={transform} transform={transform}>
                <rect width="66" height="44" fill="#5bb2c3" />
                <path
                  d="M0 24L13 19L16 13L29 10L32 0H0Z M0 31L15 27L23 31L39 20L55 29L66 21V44H0Z"
                  fill="#e2e8c1"
                />
                <path d="M0 6L10 7L16 4L19 0H0Z M48 44L57 34L66 32V44Z" fill="#65a980" />
                <path d="M2 37L21 36L40 26L56 35L66 30M10 15L17 36" stroke="#fff" strokeWidth="2" />
                <rect width="66" height="44" stroke="#123f48" strokeWidth="1.5" />
                <circle cx="23" cy="16" r="6" fill="#e34829" stroke="#fff" strokeWidth="1.5" />
              </g>
            ))}
            <path d="M73 6V11M45 27H50" stroke="#e34829" strokeWidth="2.5" />
          </svg>
        )}
        {template.key === 'studio-moveable' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none" aria-hidden="true">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#e3ece8" />
            <path d="M22 35H104" stroke="#67938b" strokeWidth="2" />
            <path d="M16 27L22 17H46L52 27Z" fill="#ffbf70" />
            <rect x="16" y="27" width="36" height="22" rx="1" fill="#ed934b" />
            <path d="M31 17H37L39 27V34H29V27Z" fill="#ffe5aa" />
            <path d="M21 39H32V45H21Z" fill="#fffbec" />
            <circle cx="95" cy="35" r="14" fill="#007561" />
            <path
              d="M88 35L93 40L102 30"
              stroke="#fff"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
        {template.key === 'studio-vector-wings' && (
          <svg width="124" height="67" viewBox="0 0 124 67" aria-hidden="true">
            <rect x="3" y="3" width="118" height="61" rx="4" fill="#0c2942" />
            <circle cx="62" cy="33" r="28" fill="#154859" stroke="#34717b" />
            <path d="M17 9v8m-4-4h8m84 32v8m-4-4h8M23 51h2m77-34h2" stroke="#ffdc90" />
            {['#ff9b4e', '#51dfdb'].map((fill, i) => (
              <g key={fill} transform={`translate(62 33) scale(${i ? 1 : -1} 1)`}>
                <path
                  d="M0 0Q20-26 32-23Q42-22 25 0Q42 22 32 23Q20 26 0 0Z"
                  fill={fill}
                  stroke="#122d42"
                />
                <path d="M24-14Q17-5 0 0Q17 5 24 14M0 0H26" fill="none" stroke="#122d42" />
              </g>
            ))}
            <path d="M62 23Q60 14 54 14M62 23Q64 14 70 14" stroke="#fddc98" fill="none" />
            <ellipse cx="62" cy="34" rx="3" ry="13" fill="#152744" stroke="#ffdc90" />
          </svg>
        )}
        {template.key === 'studio-handoff' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#182b50" />
            <path
              d="M17 33Q62 -9 107 33"
              stroke="#90acd5"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeDasharray="0 5"
            />
            <path fill="#395782" d="M3 37Q37 27 82 40H3Z" />
            <path fill="#45679a" d="M48 40Q85 24 121 35V42H48Z" />
            <path fill="#2a456c" d="M9 42Q55 30 113 42Z" />
            <circle cx="40" cy="18" r="8" fill="#ffda54" stroke="#ffecb6" />
            <path fill="#0e203c" d="M3 41H121V60Q121 64 117 64H7Q3 64 3 60Z" />
            <path d="M17 51H107" stroke="#819fcb" strokeWidth="1.5" />
            {[17, 40, 107].map((x) => (
              <circle key={x} cx={x} cy="51" r="2" fill="#819fcb" />
            ))}
            <circle cx="84" cy="51" r="4" fill="#6de6cf" stroke="#effff7" />
          </svg>
        )}
        {template.key === 'studio-pinwheels' && (
          <svg width="124" height="66" viewBox="0 0 124 66" aria-hidden="true">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#fff4db" />
            <circle cx="62" cy="12" r="6" fill="#ffcc57" />
            <path fill="#5ba592" d="M3 42 Q29 34 71 50 Q92 36 121 43 V60 H3Z" />
            <path fill="#12515a" d="M3 51H121V60Q121 64 117 64H7Q3 64 3 60Z" />
            {[35, 89].map((x, i) => (
              <g key={x} transform={`translate(${x},${26 + i * 4}) scale(${1 - i * 0.17})`}>
                <path d="M0 0V30" stroke="#163848" strokeWidth="2" />
                {['#275e92', '#129c8a', '#ed6945'].map((color, j) => (
                  <ellipse
                    key={color}
                    fill={color}
                    rx="19"
                    ry="4"
                    transform={`rotate(${j * 60 + i * 20})`}
                  />
                ))}
                <circle r="3" fill="#ffcf56" stroke="white" />
              </g>
            ))}
          </svg>
        )}
        {template.key === 'studio-launch-clock' && (
          <svg width="124" height="66" viewBox="0 0 124 66" aria-hidden="true">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#122345" />
            <circle cx="85" cy="33" r="23" fill="#ffb772" />
            <path fill="#484980" d="M3 47L41 40L63 47L106 39L121 43V58H3Z" />
            <path fill="#0b1730" d="M3 48L52 51L93 45L121 48V60Q121 64 117 64H7Q3 64 3 60Z" />
            <path fill="#fa593c" d="M77 46L78 37L85 30L92 37L93 46L85 41Z" />
            <path fill="#fff9dd" d="M85 13Q77 22 82 43H88Q93 22 85 13Z" />
            <circle cx="85" cy="26" r="3" fill="#182850" />
            <path stroke="#6bddd3" strokeWidth="2" d="M14 15H36M14 44H40" />
            <text x="13" y="35" fontWeight="bold" fontSize="16" fill="#fff9dd">
              T−08
            </text>
          </svg>
        )}
        {template.key === 'studio-constellation' && (
          <svg width="124" height="66" viewBox="0 0 124 66" aria-hidden="true">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#122345" />
            <path
              stroke="#a8bfdf"
              strokeWidth="2"
              strokeLinecap="round"
              d="M17 16h0M41 49h0M57 15h0M84 23h0M104 51h0M69 56h0"
            />
            <path
              fill="none"
              stroke="#70dee0"
              strokeWidth="1.5"
              d="M16 40L33 24L50 42L66 32L86 42L106 17"
            />
            {[
              [16, 40],
              [33, 24],
              [50, 42],
              [66, 32],
              [86, 42],
              [106, 17],
            ].map(([x, y]) => (
              <g key={x} transform={`translate(${x} ${y})`}>
                <circle r="3" fill="#ffe498" />
                <path d="M-6 0H6M0 -6V6" stroke="#fff5c8" />
              </g>
            ))}
          </svg>
        )}
        {template.key === 'studio-pixel-arcade' && (
          <svg
            width="124"
            height="66"
            viewBox="0 0 124 66"
            aria-hidden="true"
            shapeRendering="crispEdges"
          >
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#242155" />
            <circle cx="100" cy="15" r="9" fill="#ffdd99" />
            <path fill="#9253a2" d="M3 32H121V56H3Z" />
            <path fill="#493579" d="M3 27H14V34H49V40H62V28H69V41H108V26H121V57H3Z" />
            <path stroke="#f59da2" strokeDasharray="2 3" d="M5 38H120M5 43H120" />
            <path stroke="#50ffe0" strokeWidth="2" d="M16 57H56M74 57H104" />
            {['translate(12 5) scale(2)', 'translate(71 18) scale(1.5) rotate(10 12 12)'].map(
              (pose) => (
                <g key={pose} transform={pose}>
                  <path fill="#ff7649" d="M10 0H14V5H10ZM0 8H24V15H0ZM4 15H20V17H18V19H6V17H4Z" />
                  <path fill="#ffd353" d="M7 4H17V5H20V7H22V15H19V17H5V15H2V7H4V5H7Z" />
                  <path fill="#111630" d="M6 7H18V9H20V14H18V16H6V14H4V9H6ZM8 19H16V21H8Z" />
                  <path fill="#50ffe0" d="M8 10H10V14H8ZM14 10H16V14H14ZM10 21H14V24H10Z" />
                </g>
              ),
            )}
          </svg>
        )}
        {template.key === 'studio-postcards' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none">
            <rect x="3" y="2" width="118" height="62" rx="3" fill="#fff8e9" stroke="#d7cbae" />
            <path fill="#9ad7d0" d="M7 6h110v41H7z" />
            <circle cx="89" cy="19" r="8" fill="#eb5538" />
            <path fill="#499e9f" d="M7 22l22 10 14-4 18 7H7zm64 12 29-11 17 4v9H71z" />
            <path fill="#167d8c" d="M7 34h110v13H7z" />
            <path stroke="#ffdb91" d="M77 36h23m-17 3h12" />
            <path fill="#143a4a" d="M37 39h40l-6 4H42zm20-27h1v27h-1zM15 14l5 2 5-2-5 4z" />
            <path fill="#fff8e9" d="M55 13v24H38z" />
            <path fill="#eb5538" d="M60 18l13 19H60zm-2-6 10 2-10 2z" />
            <path stroke="#143a4a" strokeWidth="3" d="M9 55h31" />
            <path stroke="#eb5538" strokeWidth="2" d="M98 55h15m-4-4 4 4-4 4" />
          </svg>
        )}
        {template.key === 'studio-night-mix' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#14252a" />
            <rect x="7" y="6" width="110" height="43" rx="2" fill="#284044" />
            <path d="M12 27L42 47H82L112 27" stroke="#0a191e" strokeWidth="2" />
            <path d="M54 45H70" stroke="#81958a" strokeWidth="5" />
            {['#ff8748', '#5adccb'].map((color, index) => (
              <g key={color} transform={index ? 'translate(94 27) rotate(45)' : 'translate(30 27)'}>
                <circle r="19" fill="#0b191e" stroke="#516164" />
                <circle r="16" fill="#f3e7c7" />
                <circle r="3" fill="#14252a" />
                <circle cy="-10" r="4.25" fill={color} />
                <circle cx="-8.66" cy="5" r="4.25" fill={color} />
                <circle cx="8.66" cy="5" r="4.25" fill={color} />
              </g>
            ))}
            <rect x="52" y="18" width="20" height="16" rx="2" fill="#0b191e" />
            <path d="M55 23h10" stroke="#ff8748" strokeWidth="2.5" />
            <path d="M55 29h14" stroke="#5adccb" strokeWidth="2.5" />
            <path d="M11 56H115" stroke="#e1efe6" strokeWidth="6" strokeDasharray="14 4" />
          </svg>
        )}
        {template.key === 'studio-keyboard' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#13263c" />
            <path stroke="#527087" d="M11 13h11m80 0h11" />
            {['#ff9676', '#ffd67b', '#6ddbc0', '#a8a2fc'].map((color, index) => (
              <circle key={color} cx={32 + index * 20} cy="13" r="4.5" fill={color} />
            ))}
            <rect x="8" y="21" width="108" height="39" rx="2" fill="#081620" />
            {Array.from({ length: 8 }, (_, index) => (
              <g key={index} transform={`translate(${10.5 + index * 13} 23)`}>
                <rect width="12" height="35" rx="1.5" fill="#c6bda8" />
                <rect width="12" height="32" rx="1.5" fill="#fff7e7" />
              </g>
            ))}
            {[23, 49, 62, 88, 101].map((x) => (
              <g key={x} transform={`translate(${x - 4} 22)`}>
                <rect width="8" height="21" rx="1.5" fill="#081620" />
                <rect x="1" width="6" height="18" rx="1" fill={x === 49 ? '#ffd67b' : '#24384c'} />
              </g>
            ))}
          </svg>
        )}
        {template.key === 'studio-sunrise' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#ffddac" />
            <circle cx="66" cy="30" r="17" fill="#fbc47e" />
            <circle cx="66" cy="30" r="13" fill="#ff6d35" />
            <path d="M3 32q26-11 50 7H3z" fill="#73a9a0" />
            <path d="M3 34q21-2 34 5H3zm75 5q16-10 43-9v9z" fill="#225a63" />
            <path d="M3 39h118v21q0 4-4 4H7q-4 0-4-4z" fill="#175665" />
            <path d="M56 42h20m-16 3h16m-17 3h12m-7 3h6" stroke="#ffe298" />
            <path d="M83 13l4 2 4-2m2-4 3 2 3-2" stroke="#163f4b" />
          </svg>
        )}
        {template.key === 'studio-proof' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none">
            <rect x="3" y="3" width="118" height="60" rx="4" fill="#f3f5f2" stroke="#92b6ac" />
            <path stroke="#173c43" strokeWidth="3" d="M12 13h54" />
            <path stroke="#1b7365" strokeWidth="2" d="M12 23h21m33 0h21" />
            <path fill="white" stroke="#1b7365" d="M12 28h46v18H12z" />
            <path fill="white" stroke="#99a9a8" d="M66 28h46v18H66z" />
            <path stroke="#173c43" strokeWidth="4" d="M17 37h30m24 0h30" />
            <path stroke="#de6e28" strokeWidth="2" d="M50 32v10" />
            <path stroke="#99a9a8" d="M12 54h100" />
          </svg>
        )}
        {template.key === 'studio-print-desk' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none">
            <rect x="3" y="2" width="118" height="62" rx="4" fill="#f9f6ec" stroke="#92b6ac" />
            <circle cx="18" cy="12" r="4" fill="#f17443" />
            <path stroke="#152e41" strokeWidth="2" d="M11 14h14m-11 3h8M11 21h102M87 13h26" />
            <path stroke="#152e41" strokeWidth="5" d="M30 13h33" />
            <path fill="white" d="M11 26h102v10H11zM11 43h48v12H11zM65 43h48v12H65z" />
            <path stroke="#12685e" strokeWidth="2" d="M11 36h102M11 55h48m6 0h48" />
            <path stroke="#b34324" strokeWidth="4" d="M16 31h17M18 49h10m44 0h10" />
            <path stroke="#12685e" strokeWidth="4" d="M36 31h27M31 49h20m34 0h20" />
          </svg>
        )}
        {template.key === 'studio-fields' && (
          <svg width="124" height="66" viewBox="0 0 124 66" fill="none">
            <rect x="3" y="3" width="118" height="60" rx="4" fill="#fffdf8" stroke="#92b6ac" />
            <path stroke="#147665" strokeWidth="4" d="M5 5h114" />
            <path stroke="#153c42" strokeWidth="3" d="M13 18h42m29 0h26" />
            <rect x="13" y="29" width="36" height="23" rx="3" stroke="#147665" strokeWidth="2" />
            <rect x="55" y="29" width="55" height="23" rx="3" stroke="#92b6ac" />
            <text x="19" y="44" fontSize="11" fill="#153c42">
              123
            </text>
            <path stroke="#147665" d="M42 34v13" />
          </svg>
        )}
        {template.key === 'studio-redundancy' && (
          <div className="studio-template-network">
            <div />
            <div className="studio-template-network-branches">
              <div />
              <div />
            </div>
          </div>
        )}
        {template.key === 'studio-bouncing-ball' && <div className="studio-template-ball" />}
        {template.key === 'studio-mass-and-impulse' && (
          <div className="studio-template-mass">
            <div className="studio-template-ball" />
            <div className="studio-template-ball" />
          </div>
        )}
      </div>
      <b>{template.name}</b>
      <small>{template.summary}</small>
    </button>
  );
}
