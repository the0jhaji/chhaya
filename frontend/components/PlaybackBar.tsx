"use client";

import { formatClock, PLAYBACK_SPEEDS } from "@/lib/playback";
import type { SimulationEvent } from "@/lib/types";

type Props = {
  enabled: boolean;
  playing: boolean;
  timeS: number;
  durationS: number;
  speed: number;
  events: SimulationEvent[];
  selectedEventIndex: number | null;
  onPlay: () => void;
  onPause: () => void;
  onRestart: () => void;
  onSeek: (timeS: number) => void;
  onSpeed: (speed: number) => void;
  onSelectEvent: (index: number) => void;
};

export default function PlaybackBar({
  enabled,
  playing,
  timeS,
  durationS,
  speed,
  events,
  selectedEventIndex,
  onPlay,
  onPause,
  onRestart,
  onSeek,
  onSpeed,
  onSelectEvent,
}: Props) {
  const span = durationS > 0 ? durationS : 1;
  return (
    <section className="playback">
      <div className="transport">
        <button type="button" onClick={playing ? onPause : onPlay} disabled={!enabled}>
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" onClick={onRestart} disabled={!enabled}>
          Restart
        </button>
        <label>
          Speed
          <select value={speed} disabled={!enabled} onChange={(event) => onSpeed(Number(event.target.value))}>
            {PLAYBACK_SPEEDS.map((value) => (
              <option key={value} value={value}>
                {value}×
              </option>
            ))}
          </select>
        </label>
        <p className="clock">
          <span>{formatClock(timeS)}</span>
          <span>{formatClock(durationS)}</span>
        </p>
      </div>
      <div className="timeline">
        <input
          type="range"
          min={0}
          max={durationS}
          step={1}
          value={Math.min(timeS, durationS)}
          disabled={!enabled}
          onPointerDown={onPause}
          onChange={(event) => onSeek(Number(event.target.value))}
          aria-label="Simulation time"
        />
        {events.map((event, index) => (
          <button
            key={`${event.event_type}-${event.time_s}-${index}`}
            type="button"
            className={index === selectedEventIndex ? "event-tick selected" : "event-tick"}
            style={{ left: `${(event.time_s / span) * 100}%` }}
            title={`${event.event_type} at ${formatClock(event.time_s)}`}
            onClick={() => onSelectEvent(index)}
          />
        ))}
      </div>
    </section>
  );
}
