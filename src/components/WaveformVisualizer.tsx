import React from 'react';

interface WaveformVisualizerProps {
  level: number; // 0..1 live microphone RMS amplitude
  active: boolean;
  tone?: 'green' | 'gold';
}

const BAR_WEIGHTS = [
  0.28, 0.45, 0.62, 0.4, 0.78, 0.94, 0.68, 1, 0.82, 0.56, 0.9, 0.72, 0.48, 0.65, 0.36, 0.24,
];

export const WaveformVisualizer: React.FC<WaveformVisualizerProps> = ({
  level,
  active,
  tone = 'green',
}) => {
  const clamped = active ? Math.max(0.08, Math.min(1, level * 4.5)) : 0.06;
  const barColor = tone === 'gold' ? 'bg-gold-500' : 'bg-forest-800';

  return (
    <div
      className="flex items-center justify-center gap-1.5 h-16 px-2"
      aria-label={active ? 'مستوى الصوت النشط' : 'الصوت متوقف'}
    >
      {BAR_WEIGHTS.map((weight, idx) => {
        const dynamicScale = active
          ? Math.min(1, Math.max(0.14, clamped * weight + Math.sin(idx * 1.4 + level * 16) * 0.08 * clamped))
          : 0.1;
        return (
          <span
            key={idx}
            className={`w-1.5 h-14 rounded-full transition-transform duration-100 ease-out origin-center ${
              active ? barColor : 'bg-forest-900/15'
            }`}
            style={{
              transform: `scaleY(${dynamicScale.toFixed(3)})`,
            }}
          />
        );
      })}
    </div>
  );
};
