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
