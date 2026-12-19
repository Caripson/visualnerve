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
