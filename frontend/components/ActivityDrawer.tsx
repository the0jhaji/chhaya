"use client";

import { useState } from "react";
import type { UserActivity } from "@/lib/types";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  activities: UserActivity[];
  onSaveActivities: (activities: UserActivity[]) => void;
  horizonDays: number;
};

export default function ActivityDrawer({
  isOpen,
  onClose,
  activities,
  onSaveActivities,
  horizonDays,
}: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:30");
  const [allDays, setAllDays] = useState(true);
  const [selectedDays, setSelectedDays] = useState<number[]>([0]);
  const [usesRf, setUsesRf] = useState(false);
  const [sensitivity, setSensitivity] = useState<"Normal" | "Sensitive">("Normal");
  const [validationError, setValidationError] = useState("");

  if (!isOpen) return null;

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setStartTime("09:00");
    setEndTime("10:30");
    setAllDays(true);
    setSelectedDays([0]);
    setUsesRf(false);
    setSensitivity("Normal");
    setValidationError("");
  };

  const handleStartEdit = (act: UserActivity) => {
    setEditingId(act.id);
    setName(act.name);
    setStartTime(act.startTime);
    setEndTime(act.endTime);
    if (!act.days || act.days.length === horizonDays) {
      setAllDays(true);
      setSelectedDays(Array.from({ length: horizonDays }, (_, i) => i));
    } else {
      setAllDays(false);
      setSelectedDays(act.days);
    }
    setUsesRf(act.usesRf);
    setSensitivity(act.sensitivity);
    setValidationError("");
  };

  const handleDelete = (id: string) => {
    const updated = activities.filter((a) => a.id !== id);
    onSaveActivities(updated);
    if (editingId === id) resetForm();
  };

  const handleClearAll = () => {
    if (window.confirm("Clear all user-registered activities from your browser session?")) {
      onSaveActivities([]);
      resetForm();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setValidationError("Activity name is required.");
      return;
    }
    if (cleanName.length > 40) {
      setValidationError("Activity name must be 40 characters or fewer.");
      return;
    }
    if (!startTime || !endTime) {
      setValidationError("Start and end times are required.");
      return;
    }

    if (!editingId && activities.length >= 8) {
      setValidationError("Maximum limit of 8 activities reached.");
      return;
    }

    const daysList = allDays ? Array.from({ length: horizonDays }, (_, i) => i) : selectedDays;

    if (daysList.length === 0) {
      setValidationError("Please select at least one day.");
      return;
    }

    if (editingId) {
      const updated = activities.map((a) =>
        a.id === editingId
          ? {
              ...a,
              name: cleanName,
              startTime,
              endTime,
              days: daysList,
              usesRf,
              sensitivity,
            }
          : a
      );
      onSaveActivities(updated);
    } else {
      const newAct: UserActivity = {
        id: `act_${Date.now()}`,
        name: cleanName,
        startTime,
        endTime,
        days: daysList,
        usesRf,
        sensitivity,
      };
      onSaveActivities([...activities, newAct]);
    }

    resetForm();
  };

  const toggleDay = (dayIndex: number) => {
    if (selectedDays.includes(dayIndex)) {
      setSelectedDays(selectedDays.filter((d) => d !== dayIndex));
    } else {
      setSelectedDays([...selectedDays, dayIndex].sort());
    }
  };

  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="activity-drawer" aria-label="Manage user activities">
        <div className="drawer-heading">
          <div>
            <small>BROWSER-LOCAL SIMULATION</small>
            <h2>User-registered activities</h2>
          </div>
          <button onClick={onClose} aria-label="Close activities drawer">×</button>
        </div>

        <div className="drawer-content activity-drawer-content">
          {/* Privacy Banner */}
          <div className="activity-privacy-banner">
            <span className="privacy-badge">STRICT LOCAL PRIVACY</span>
            <p>
              Use example names only. Activities stay in your browser (sessionStorage) and are <strong>never</strong> uploaded, transmitted, or logged on the server.
            </p>
          </div>

          {/* Activity Form */}
          <form onSubmit={handleSubmit} className="activity-form">
            <h4>{editingId ? "Edit activity" : `Add activity (${activities.length}/8)`}</h4>

            {validationError && (
              <p className="inline-error" role="alert">{validationError}</p>
            )}

            <div className="form-group">
              <label htmlFor="act-name">Activity name (max 40 chars)</label>
              <input
                id="act-name"
                type="text"
                maxLength={40}
                placeholder="e.g. Field inspection, Routine logistics"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!editingId && activities.length >= 8}
              />
            </div>

            <div className="form-row">
              <div className="form-group">
                <label htmlFor="act-start">Start time</label>
                <input
                  id="act-start"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label htmlFor="act-end">End time (can cross midnight)</label>
                <input
                  id="act-end"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>

            <div className="form-group">
              <label>Days of Horizon</label>
              <div className="days-options">
                <label className="radio-label">
                  <input
                    type="radio"
                    name="daysOption"
                    checked={allDays}
                    onChange={() => setAllDays(true)}
                  />
                  <span>Every day (Day 1 to {horizonDays})</span>
                </label>
                <label className="radio-label">
                  <input
                    type="radio"
                    name="daysOption"
                    checked={!allDays}
                    onChange={() => setAllDays(false)}
                  />
                  <span>Specific days</span>
                </label>
              </div>

              {!allDays && (
                <div className="day-checkboxes">
                  {Array.from({ length: horizonDays }).map((_, dIdx) => (
                    <button
                      type="button"
                      key={`day-btn-${dIdx}`}
                      className={`day-toggle-btn ${selectedDays.includes(dIdx) ? "day-toggle-active" : ""}`}
                      onClick={() => toggleDay(dIdx)}
                    >
                      Day {dIdx + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="form-row">
              <div className="form-group">
                <label htmlFor="act-sensitivity">Sensitivity class</label>
                <select
                  id="act-sensitivity"
                  value={sensitivity}
                  onChange={(e) => setSensitivity(e.target.value as "Normal" | "Sensitive")}
                >
                  <option value="Normal">Normal</option>
                  <option value="Sensitive">Sensitive (high awareness priority)</option>
                </select>
              </div>

              <div className="form-group checkbox-group">
                <label className="toggle-label" htmlFor="act-rf">
                  <input
                    id="act-rf"
                    type="checkbox"
                    checked={usesRf}
                    onChange={(e) => setUsesRf(e.target.checked)}
                  />
                  <span>Uses radio / radar emissions</span>
                </label>
              </div>
            </div>

            <div className="form-actions">
              <button
                type="submit"
                className="primary-button"
                disabled={!editingId && activities.length >= 8}
              >
                {editingId ? "Update activity" : "Add activity"}
              </button>
              {editingId && (
                <button type="button" className="small-btn" onClick={resetForm}>
                  Cancel edit
                </button>
              )}
            </div>
          </form>

          {/* Existing Activities List */}
          <div className="existing-activities-section">
            <div className="existing-head">
              <h4>Saved activities ({activities.length})</h4>
              {activities.length > 0 && (
                <button className="small-btn clear-all-btn" onClick={handleClearAll}>
                  Clear all
                </button>
              )}
            </div>

            {activities.length === 0 ? (
              <p className="inline-state">No activities saved in this session.</p>
            ) : (
              <div className="drawer-activities-list">
                {activities.map((act) => (
                  <article key={act.id} className="drawer-activity-item">
                    <div className="act-info">
                      <strong>{act.name}</strong>
                      <span>
                        {act.startTime} - {act.endTime} ·{" "}
                        {act.days?.length === horizonDays
                          ? "Every day"
                          : `Days ${act.days?.map((d) => d + 1).join(", ")}`}
                      </span>
                      <div className="act-badges">
                        <span className={`tag-chip ${act.sensitivity === "Sensitive" ? "tag-sensitive" : "tag-normal"}`}>
                          {act.sensitivity}
                        </span>
                        {act.usesRf && <span className="tag-chip tag-rf">RF</span>}
                      </div>
                    </div>
                    <div className="act-actions">
                      <button className="small-btn" onClick={() => handleStartEdit(act)}>Edit</button>
                      <button className="small-btn delete-btn" onClick={() => handleDelete(act.id)}>×</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
