import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useStudioMasterVolume } from './StudioMediaPlayback';

export function StudioMasterVolume() {
  const master = useStudioMasterVolume();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const [panel, setPanel] = useState<HTMLDivElement>();
  useEffect(() => {
    if (!panel) return;
    const dismiss = () => panel.hidePopover();
    window.addEventListener('resize', dismiss);
    return () => window.removeEventListener('resize', dismiss);
  }, [panel]);
  if (!master) return null;

  const { volume, setVolume } = master;
  const { level, muted } = volume;
  const value = muted ? 0 : level;
  const Icon = muted ? VolumeX : level < 50 ? Volume1 : Volume2;
  const description = muted ? 'Muted' : `${level}%`;
  return (
    <>
      <button
        ref={button}
        type="button"
        className="studio-action-icon"
        aria-label="Master volume"
        aria-description={description}
        title={`Master volume · ${description}`}
        popoverTarget={id}
      >
        <Icon size={16} aria-hidden="true" />
      </button>
      <div
        id={id}
        className="studio-master-volume"
        role="group"
        aria-label="Playback volume"
        popover="auto"
        onBeforeToggle={(event) => {
          if (event.newState !== 'open' || !button.current) return;
          const box = button.current.getBoundingClientRect();
          const style = event.currentTarget.style;
          style.setProperty('--volume-x', `${box.left + box.width / 2}px`);
          const above = box.top > window.innerHeight / 2;
          style.top = above ? 'auto' : `${box.bottom + 5}px`;
          style.bottom = above ? `${window.innerHeight - box.top + 5}px` : 'auto';
        }}
        onToggle={(event) => {
          const visible = event.newState === 'open';
          setPanel(visible ? event.currentTarget : undefined);
          if (visible) slider.current?.focus({ preventScroll: true });
        }}
        onKeyDown={(event) => {
          if (event.key === 'Tab') {
            const group = event.currentTarget;
            requestAnimationFrame(() => {
              if (group.isConnected && !group.contains(document.activeElement)) group.hidePopover();
            });
          }
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.hidePopover();
          button.current?.focus();
        }}
      >
        <input
          ref={slider}
          type="range"
          min={0}
          max={100}
          value={value}
          aria-label="Master volume"
          aria-valuetext={description}
          onChange={(event) => {
            const next = event.currentTarget.valueAsNumber;
            setVolume({ level: next || level, muted: next === 0 });
          }}
        />
        <span aria-hidden="true">{value}%</span>
        <button
          type="button"
          className="studio-action-icon"
          aria-label="Mute"
          aria-pressed={muted}
          title={muted ? `Unmute · ${level}%` : 'Mute'}
          onClick={() => setVolume({ level, muted: !muted })}
        >
          <VolumeX size={16} aria-hidden="true" />
        </button>
      </div>
    </>
  );
}
