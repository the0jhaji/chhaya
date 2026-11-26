"use client";

import { formatClock } from "@/lib/playback";
import type { EntityState, SimulationEvent } from "@/lib/types";

type Props = {
  entity: EntityState | null;
  events: SimulationEvent[];
  selectedEventIndex: number | null;
  onSelectEvent: (index: number) => void;
};

export default function DetailPanel({ entity, events, selectedEventIndex, onSelectEvent }: Props) {
  const selectedEvent = selectedEventIndex === null ? null : events[selectedEventIndex] ?? null;
  return (
    <aside className="panel panel-right">
      <div className="panel-heading">
        <h2>Entity</h2>
        <span>{entity ? entity.status : "None"}</span>
      </div>
      {entity ? (
        <dl className="facts">
          <div>
            <dt>Name</dt>
            <dd>{entity.name}</dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>{entity.entity_type}</dd>
          </div>
          <div>
            <dt>Position</dt>
            <dd>
              {entity.position.lat.toFixed(4)}, {entity.position.lon.toFixed(4)}
            </dd>
          </div>
          <div>
            <dt>Altitude</dt>
            <dd>{entity.position.altitude_m.toFixed(0)} m</dd>
          </div>
          <div>
            <dt>Heading</dt>
            <dd>{entity.heading_deg.toFixed(1)}°</dd>
          </div>
          <div>
            <dt>Speed</dt>
            <dd>{entity.speed_mps.toFixed(2)} m/s</dd>
          </div>
        </dl>
      ) : (
        <p className="muted">Select a marker on the globe. Positions come from recorded snapshots.</p>
      )}

      <div className="panel-heading event-heading">
        <h2>Events</h2>
        <span>{events.length}</span>
      </div>
      {events.length === 0 ? <p className="muted">No events in this run.</p> : null}
      <ul className="event-list">
        {events.map((event, index) => (
          <li key={`${event.event_type}-${event.time_s}-${index}`}>
            <button
              type="button"
              className={index === selectedEventIndex ? "event-item selected" : "event-item"}
              onClick={() => onSelectEvent(index)}
            >
              <strong>{event.event_type.replaceAll("_", " ")}</strong>
              <span>{formatClock(event.time_s)}</span>
            </button>
          </li>
        ))}
      </ul>
      {selectedEvent ? <p className="event-copy">{selectedEvent.message}</p> : null}
    </aside>
  );
}
