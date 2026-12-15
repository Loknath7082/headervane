import { RadarIcon, WrenchIcon } from './Icons';

export type ReportMode = 'dev' | 'recon';

export interface ModeToggleProps {
  mode: ReportMode;
  onChange: (mode: ReportMode) => void;
}

export function ModeToggle({ mode, onChange }: ModeToggleProps) {
  return (
    <div
      className="segmented"
      role="group"
      aria-label="Report view mode"
    >
      <button
        type="button"
        className="segment"
        onClick={() => onChange('dev')}
        aria-pressed={mode === 'dev'}
      >
        <WrenchIcon className="h-3.5 w-3.5" />
        Dev / Fix
      </button>
      <button
        type="button"
        className="segment"
        onClick={() => onChange('recon')}
        aria-pressed={mode === 'recon'}
      >
        <RadarIcon className="h-3.5 w-3.5" />
        Security / Recon
      </button>
    </div>
  );
}
