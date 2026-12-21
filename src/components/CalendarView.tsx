import React, { useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import type {
  Account,
  CalendarEvent,
  SaveCalendarEventInput,
} from "../types/mail";

interface CalendarViewProps {
  accounts: Account[];
  events: CalendarEvent[];
  isSyncingGoogle?: boolean;
  onSyncGoogleCalendar?: () => Promise<void>;
  onSaveEvent: (input: SaveCalendarEventInput) => Promise<void>;
  onDeleteEvent: (id: string) => Promise<void>;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EVENT_COLORS = ["#0F6CBD", "#107C10", "#8764B8", "#CA5010", "#D13438", "#038387"];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  accounts,
  events,
  isSyncingGoogle = false,
  onSyncGoogleCalendar,
  onSaveEvent,
  onDeleteEvent,
}) => {
  const hasGoogleOAuth = accounts.some(
    (a) => a.provider === "google" && a.authType === "oauth2"
  );
  const [cursor, setCursor] = useState(() => new Date());
  const [editing, setEditing] = useState<SaveCalendarEventInput | null>(null);
  const [saving, setSaving] = useState(false);

  const todayStr = dateKey(new Date());
  const year = cursor.getFullYear();
  const month = cursor.getMonth();

  const monthCells = useMemo(() => {
    const first = new Date(year, month, 1);
    const startOffset = first.getDay();
    const start = new Date(year, month, 1 - startOffset);
    const cells: Date[] = [];
    for (let i = 0; i < 42; i++) {
      cells.push(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    }
    return cells;
  }, [year, month]);

  const eventsByDay = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};
    for (const ev of events) {
      const key = ev.startIso.slice(0, 10);
      if (!map[key]) map[key] = [];
      map[key].push(ev);
    }
    return map;
  }, [events]);

  const upcomingEvents = useMemo(() => {
    return [...events]
      .filter((e) => e.startIso.slice(0, 10) >= todayStr)
      .sort((a, b) => a.startIso.localeCompare(b.startIso))
      .slice(0, 8);
  }, [events, todayStr]);

  const openNewEvent = (dayStr: string) => {
    setEditing({
      id: null,
      accountId: accounts[0]?.id || "demo-outlook-account",
      title: "",
      description: "",
      location: "",
      startIso: `${dayStr}T09:00`,
      endIso: `${dayStr}T10:00`,
      allDay: false,
      color: "#0F6CBD",
      attendees: [],
    });
  };

  const openExistingEvent = (ev: CalendarEvent) => {
    setEditing({
      id: ev.id,
      accountId: ev.accountId,
      title: ev.title,
      description: ev.description,
      location: ev.location,
      startIso: ev.startIso.slice(0, 16),
      endIso: ev.endIso.slice(0, 16),
      allDay: ev.allDay,
      color: ev.color,
      attendees: ev.attendees,
    });
  };

  const handleSave = async () => {
    if (!editing || !editing.title.trim()) return;
    setSaving(true);
    try {
      await onSaveEvent({
        ...editing,
        startIso: editing.startIso.length === 16 ? `${editing.startIso}:00` : editing.startIso,
        endIso: editing.endIso.length === 16 ? `${editing.endIso}:00` : editing.endIso,
      });
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="calendar-shell">
      <aside className="calendar-sidebar">
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <button className="btn-primary" onClick={() => openNewEvent(todayStr)}>
            <Plus size={15} />
            New event
          </button>
          {hasGoogleOAuth && onSyncGoogleCalendar && (
            <button
              className="btn-secondary"
              disabled={isSyncingGoogle}
              onClick={onSyncGoogleCalendar}
            >
              <RefreshCw size={14} className={isSyncingGoogle ? "spin" : ""} />
              {isSyncingGoogle ? "Syncing Google..." : "Sync Google Calendar"}
            </button>
          )}
        </div>

        <div>
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "var(--fg-secondary)",
              textTransform: "uppercase",
              marginBottom: 10,
            }}
          >
            Upcoming Agenda
          </div>
          {upcomingEvents.length === 0 ? (
            <div style={{ fontSize: 12.5, color: "var(--fg-muted)" }}>
              No upcoming events scheduled.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {upcomingEvents.map((ev) => (
                <div
                  key={ev.id}
                  onClick={() => openExistingEvent(ev)}
                  style={{
                    borderLeft: `3px solid ${ev.color}`,
                    padding: "6px 10px",
                    background: "var(--bg-subtle)",
                    borderRadius: "0 6px 6px 0",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{ev.title}</div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: "var(--fg-secondary)",
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      marginTop: 2,
                    }}
                  >
                    <Clock size={11} />
                    {ev.startIso.slice(0, 10)}{" "}
                    {ev.allDay ? "(All day)" : ev.startIso.slice(11, 16)}
                  </div>
                  {ev.location && (
                    <div
                      style={{
                        fontSize: 11.5,
                        color: "var(--fg-muted)",
                        display: "flex",
                        alignItems: "center",
                        gap: 4,
                        marginTop: 2,
                      }}
                    >
                      <MapPin size={11} />
                      {ev.location}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      <section className="calendar-main">
        <div className="calendar-toolbar">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              className="btn-secondary"
              onClick={() => setCursor(new Date())}
            >
              Today
            </button>
            <button
              className="ribbon-btn"
              onClick={() => setCursor(new Date(year, month - 1, 1))}
              title="Previous month"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              className="ribbon-btn"
              onClick={() => setCursor(new Date(year, month + 1, 1))}
              title="Next month"
            >
              <ChevronRight size={16} />
            </button>
            <h2 style={{ margin: "0 0 0 6px", fontSize: 17, fontWeight: 600 }}>
              {cursor.toLocaleDateString([], { month: "long", year: "numeric" })}
            </h2>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12,
              color: "var(--fg-secondary)",
            }}
          >
            <CalendarIcon size={14} />
            Click any date to add an event
          </div>
        </div>

        <div className="calendar-weekday-header">
          {WEEKDAYS.map((w) => (
            <div key={w} className="calendar-weekday-cell">
              {w}
            </div>
          ))}
        </div>

        <div className="calendar-grid">
          {monthCells.map((day) => {
            const key = dateKey(day);
            const isOtherMonth = day.getMonth() !== month;
            const isToday = key === todayStr;
            const dayEvents = eventsByDay[key] || [];
            return (
              <div
                key={key}
                className={`calendar-day-cell ${isOtherMonth ? "other-month" : ""}`}
                onClick={() => openNewEvent(key)}
              >
                <span className={`day-num ${isToday ? "today" : ""}`}>
                  {day.getDate()}
                </span>
                {dayEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="cal-event-pill"
                    style={{ background: ev.color }}
                    onClick={(e) => {
                      e.stopPropagation();
                      openExistingEvent(ev);
                    }}
                    title={`${ev.title}${ev.location ? ` — ${ev.location}` : ""}`}
                  >
                    {!ev.allDay && `${ev.startIso.slice(11, 16)} `}
                    {ev.title}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </section>

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editing.id ? "Edit event" : "New calendar event"}</h3>
              <button className="ribbon-btn" onClick={() => setEditing(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-row">
                <label className="form-label">Title</label>
                <input
                  className="form-input"
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  placeholder="Add a title"
                  autoFocus
                />
              </div>

              <div className="form-grid-2">
                <div className="form-row">
                  <label className="form-label">Start</label>
                  <input
                    className="form-input"
                    type="datetime-local"
                    value={editing.startIso}
                    onChange={(e) => setEditing({ ...editing, startIso: e.target.value })}
                  />
                </div>
                <div className="form-row">
                  <label className="form-label">End</label>
                  <input
                    className="form-input"
                    type="datetime-local"
                    value={editing.endIso}
                    onChange={(e) => setEditing({ ...editing, endIso: e.target.value })}
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-row">
                  <label className="form-label">Location</label>
                  <input
                    className="form-input"
                    value={editing.location}
                    onChange={(e) => setEditing({ ...editing, location: e.target.value })}
                    placeholder="Meeting room or Teams link"
                  />
                </div>
                <div className="form-row">
                  <label className="form-label">Category Color</label>
                  <div style={{ display: "flex", gap: 8, paddingTop: 4 }}>
                    {EVENT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setEditing({ ...editing, color: c })}
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: "50%",
                          background: c,
                          border:
                            editing.color === c
                              ? "2.5px solid var(--fg-primary)"
                              : "2px solid transparent",
                          cursor: "pointer",
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={editing.allDay}
                  onChange={(e) => setEditing({ ...editing, allDay: e.target.checked })}
                />
                All-day event
              </label>

              <div className="form-row">
                <label className="form-label">Description</label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  placeholder="Agenda notes..."
                />
              </div>
            </div>
            <div className="modal-footer">
              <div>
                {editing.id && (
                  <button
                    className="btn-danger"
                    onClick={async () => {
                      if (editing.id) {
                        await onDeleteEvent(editing.id);
                        setEditing(null);
                      }
                    }}
                  >
                    <Trash2 size={14} />
                    Delete
                  </button>
                )}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn-secondary" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button
                  className="btn-primary"
                  disabled={saving || !editing.title.trim()}
                  onClick={handleSave}
                >
                  Save event
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
