import { useState } from 'react'
import ZoneSelector from './ZoneSelector'
import { useI18n } from '../i18n'

const ACTION_TYPES = [
  { id: 'header',    icon: '🦅' },
  { id: 'shot',      icon: '⚡' },
  { id: 'goal',      icon: '⚽' },
  { id: 'pass',      icon: '➡' },
  { id: 'clearance', icon: '↩' },
  { id: 'block',     icon: '🛡' },
  { id: 'touch',     icon: '✋' },
  { id: 'save',      icon: '🧤' },
  { id: 'woodwork',  icon: '🥅' },
  { id: 'foul',      icon: '🟨' },
]

// Shown while action_type is shot/header/save/block/woodwork: picking one of these answers
// "what happened next" in a single tap instead of making the coach open a second event from
// scratch and re-figure-out which action type/team/zone that follow-up needs. Every option
// but the terminal one chains straight into a pre-filled follow-up event (see confirmEvent);
// the terminal option needs no follow-up event at all — the ball just goes out from here, so
// it only sets this event's own outcome and ball_zone_after.
// A rebound_shot follow-up is itself a 'shot', so once it's confirmed this same picker reopens
// for it — a save/block/woodwork chain naturally continues through another shot, save, etc.
const SHOT_RESULTS = [
  { id: 'goal',       icon: '⚽', followUp: { action_type: 'goal',     team: 'attacking' } },
  { id: 'saved',      icon: '🧤', followUp: { action_type: 'save',     team: 'defending' } },
  { id: 'woodwork',   icon: '🥅', followUp: { action_type: 'woodwork', team: 'attacking' } },
  { id: 'blocked',    icon: '🛡', followUp: { action_type: 'block',    team: 'defending' } },
  { id: 'off_target', icon: '🚫', followUp: null },
]

const REBOUND_RESULTS = [
  { id: 'rebound_goal', icon: '⚽', followUp: { action_type: 'goal',      team: 'attacking' } },
  { id: 'rebound_shot', icon: '⚡', followUp: { action_type: 'shot',      team: 'attacking' } },
  { id: 'cleared',      icon: '↩', followUp: { action_type: 'clearance', team: 'defending' } },
  { id: 'out_of_play',  icon: '🚫', followUp: null },
]

const NEXT_STEP_OPTIONS = {
  shot: SHOT_RESULTS,
  header: SHOT_RESULTS,
  save: REBOUND_RESULTS,
  block: REBOUND_RESULTS,
  woodwork: REBOUND_RESULTS,
}

// Options whose follow-up has no team/action_type of its own — the ball simply leaves play
// from the current event, so there's nothing to chain, only this event's own fields to set.
const TERMINAL_RESULT_IDS = new Set(['off_target', 'out_of_play'])

// zone_before/zone_after share the pitch's five zones, plus "at the corner" — only sensible
// as a zone_before (and only really for the very first event: the phase starts there before
// the ball has reached any pitch zone), so it lives in EVENT_ZONES rather than the shared
// ZoneSelector used for target_zone/termination_zone, which never offer it.
const EVENT_ZONES = ['near_post', 'far_post', 'penalty_spot', 'center', 'outside_area']

const BLANK_EVENT = {
  jersey_number: '',
  team: 'attacking',
  zone_before: 'corner_flag',
  zone_after: 'near_post',
  // Null unless the ball ends up somewhere other than where the acting player stays — e.g.
  // a shooter stands his ground at the penalty spot (zone_after) while the shot itself
  // travels toward near_post (ball_zone_after). Schema field since v1.0, now surfaced here.
  ball_zone_after: null,
  action_type: 'pass',
  outcome: 'success',
}

function actionIcon(id) {
  return ACTION_TYPES.find(a => a.id === id)?.icon ?? ''
}

export default function EventsSection({ events, onChange, executorJerseys = [] }) {
  const { t } = useI18n()
  const [showForm, setShowForm] = useState(events.length === 0)
  const [form, setForm] = useState(BLANK_EVENT)
  const [editIdx, setEditIdx] = useState(null)
  // Which "what happened next" chip is picked, if any — drives the auto-chained follow-up
  // event in confirmEvent(). Cleared whenever the action type itself changes, since a stale
  // choice from a previous shot/save shouldn't silently carry over to an unrelated action.
  const [nextStep, setNextStep] = useState(null)

  const setField = (field, value) => setForm(f => ({ ...f, [field]: value }))

  const setActionType = (id) => {
    setField('action_type', id)
    setNextStep(null)
  }

  const pickNextStep = (result) => {
    setNextStep(result)
    if (TERMINAL_RESULT_IDS.has(result.id)) {
      setForm(f => ({ ...f, outcome: 'fail', ball_zone_after: 'outside_area' }))
    } else if (result.id === 'goal' || result.id === 'rebound_goal') {
      setForm(f => ({ ...f, outcome: 'success' }))
    }
  }

  // Numbers already seen in this corner — most recently used first — so a player who keeps
  // coming up (the keeper clearing twice, a recurring duel) is a tap instead of a retype.
  // The executor(s) are included too: on the very first event, there's nothing from `events`
  // yet, and the executor is often the next player to touch the ball again.
  const recentJerseys = [...new Set([...events.map(e => e.jersey_number).reverse(), ...executorJerseys].filter(Boolean))].slice(0, 8)

  // Where the ball itself was left — not the player — is the correct starting point for the
  // next contact. Most of the time nobody set ball_zone_after, so this just falls back to
  // the player's own zone_after, same as before.
  const handoffZone = ev => ev?.ball_zone_after ?? ev?.zone_after

  // The first event starts at the corner itself; every event after that picks up roughly
  // where the previous one left off, so defaulting to its zone_after saves a tap and keeps
  // the sequence visually continuous on the pitch diagram.
  const openAdd = () => {
    const handoff = handoffZone(events.at(-1))
    setForm({ ...BLANK_EVENT, zone_before: handoff ?? 'corner_flag' })
    setEditIdx(null)
    setNextStep(null)
    setShowForm(true)
  }

  const openEdit = (idx) => {
    setForm({ ...events[idx] })
    setEditIdx(idx)
    setNextStep(null)
    setShowForm(true)
  }

  const confirmEvent = () => {
    if (editIdx !== null) {
      const updated = [...events]
      updated[editIdx] = { ...form }
      onChange(updated)
      setShowForm(false)
      setEditIdx(null)
      setForm(BLANK_EVENT)
      setNextStep(null)
      return
    }
    const justAdded = { ...form }
    onChange([...events, justAdded])
    const handoff = handoffZone(justAdded) ?? justAdded.zone_after
    // Rapid entry: the form stays open for the next event instead of closing — a corner
    // with four or five ball contacts shouldn't need four or five "+ Add Event" taps too.
    // When a next-step chip was picked, the next event is pre-staged as that exact follow-up
    // (goal/save/woodwork/block/clearance/shot) instead of defaulting to a blank pass.
    setForm(nextStep?.followUp
      ? {
          ...BLANK_EVENT,
          team: nextStep.followUp.team,
          action_type: nextStep.followUp.action_type,
          zone_before: handoff,
          zone_after: handoff,
          outcome: nextStep.followUp.action_type === 'goal' ? 'success' : BLANK_EVENT.outcome,
        }
      : { ...BLANK_EVENT, zone_before: handoff })
    setNextStep(null)
  }

  const removeEvent = (idx) => {
    onChange(events.filter((_, i) => i !== idx))
    if (editIdx === idx) {
      setShowForm(false)
      setEditIdx(null)
    }
  }

  const moveUp = (idx) => {
    if (idx === 0) return
    const updated = [...events]
    ;[updated[idx - 1], updated[idx]] = [updated[idx], updated[idx - 1]]
    onChange(updated)
  }

  const moveDown = (idx) => {
    if (idx === events.length - 1) return
    const updated = [...events]
    ;[updated[idx], updated[idx + 1]] = [updated[idx + 1], updated[idx]]
    onChange(updated)
  }

  return (
    <div>
      <p className="section-title">{t('events.title')}</p>

      {events.length === 0 && !showForm && (
        <div className="empty-state">
          <span className="empty-state-icon">📋</span>
          {t('events.empty')}
        </div>
      )}

      {events.length > 0 && (
        <div className="events-list">
          {events.map((ev, i) => (
            <div key={i} className={`event-card ${ev.team}`}>
              <div className="event-seq">{i + 1}</div>

              <div className="event-info">
                <strong>#{ev.jersey_number || '?'}</strong>{' '}
                <span className={`team-badge ${ev.team}`}>{t(`team.${ev.team}`).toLowerCase()}</span>{' '}
                {actionIcon(ev.action_type)} {t(`action.${ev.action_type}`)}
                <br />
                <span style={{ fontSize: '11px' }}>
                  {t(`zone.compact.${ev.zone_before}`)}
                  <span className="event-arrow"> → </span>
                  {t(`zone.compact.${ev.zone_after}`)}
                  {'  ·  '}
                  <span className={`outcome-dot ${ev.outcome}`} />
                  {t(`events.outcomeShort.${ev.outcome}`)}
                </span>
                {ev.ball_zone_after && (
                  <>
                    <br />
                    <span className="ball-zone-note">⚽ {t('events.ballEndedUp', { zone: t(`zone.compact.${ev.ball_zone_after}`) })}</span>
                  </>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginRight: '4px' }}>
                <button
                  className="icon-btn"
                  style={{ fontSize: '12px', opacity: i === 0 ? 0.2 : 1 }}
                  onClick={() => moveUp(i)}
                  disabled={i === 0}
                  title={t('events.moveUp')}
                >▲</button>
                <button
                  className="icon-btn"
                  style={{ fontSize: '12px', opacity: i === events.length - 1 ? 0.2 : 1 }}
                  onClick={() => moveDown(i)}
                  disabled={i === events.length - 1}
                  title={t('events.moveDown')}
                >▼</button>
              </div>

              <button
                className="icon-btn"
                style={{ fontSize: '14px', color: 'var(--text-muted)' }}
                onClick={() => openEdit(i)}
                title={t('events.edit')}
              >✎</button>
              <button className="icon-btn" onClick={() => removeEvent(i)} title={t('events.remove')}>×</button>
            </div>
          ))}
        </div>
      )}

      {!showForm ? (
        <button className="dashed-btn" style={{ marginBottom: '0' }} onClick={openAdd}>
          {t('events.addEvent')}
        </button>
      ) : (
        <div className="add-event-form">
          <p className="section-title" style={{ marginBottom: '12px' }}>
            {editIdx !== null ? t('events.editTitle', { n: editIdx + 1 }) : t('events.newTitle')}
          </p>

          <div className="field-row">
            <div className="field-group">
              <label className="field-label">{t('events.jersey')}</label>
              <input
                className="field-input"
                type="number"
                min="1"
                max="99"
                placeholder="#"
                value={form.jersey_number}
                onChange={e => setField('jersey_number', e.target.value)}
              />
              {recentJerseys.length > 0 && (
                <div className="jersey-chips">
                  {recentJerseys.map(jersey => (
                    <button
                      key={jersey}
                      type="button"
                      className={`jersey-chip ${form.jersey_number === jersey ? 'selected' : ''}`}
                      onClick={() => setField('jersey_number', jersey)}
                    >
                      #{jersey}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="field-group">
              <label className="field-label">{t('events.team')}</label>
              <div className="btn-group" style={{ flexDirection: 'column', gap: '5px' }}>
                {['attacking', 'defending'].map(team => (
                  <button
                    key={team}
                    className={`btn-option ${form.team === team ? 'selected' : ''}`}
                    onClick={() => setField('team', team)}
                    style={{ fontSize: '11px' }}
                  >
                    {t(`team.${team}`)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">{t('events.actionType')}</label>
            <div className="action-grid">
              {ACTION_TYPES.map(a => (
                <button
                  key={a.id}
                  className={`action-btn ${form.action_type === a.id ? 'selected' : ''}`}
                  onClick={() => setActionType(a.id)}
                >
                  <span className="action-icon">{a.icon}</span>
                  {t(`action.${a.id}`)}
                </button>
              ))}
            </div>
          </div>

          {NEXT_STEP_OPTIONS[form.action_type] && (() => {
            const isShotType = ['shot', 'header'].includes(form.action_type)
            return (
              <div className="field-group">
                <label className="field-label">{t(isShotType ? 'events.shotResult' : 'events.nextStep')}</label>
                <div className="btn-group" style={{ flexWrap: 'wrap' }}>
                  {NEXT_STEP_OPTIONS[form.action_type].map(r => (
                    <button
                      key={r.id}
                      type="button"
                      className={`btn-option ${nextStep?.id === r.id ? 'selected' : ''}`}
                      onClick={() => pickNextStep(r)}
                    >
                      {r.icon} {t(`events.resultOption.${r.id}`)}
                    </button>
                  ))}
                </div>
                <p className="field-hint">{t(isShotType ? 'events.shotResultHint' : 'events.nextStepHint')}</p>
              </div>
            )
          })()}

          <div className="field-group">
            <label className="field-label">{t('events.zoneBefore')}</label>
            <div className="zone-grid">
              <button
                className={`zone-btn ${form.zone_before === 'corner_flag' ? 'selected' : ''}`}
                style={{ gridColumn: 'span 2' }}
                onClick={() => setField('zone_before', 'corner_flag')}
              >
                {t('zone.button.corner_flag')}
              </button>
              {EVENT_ZONES.map(zone => (
                <button
                  key={zone}
                  data-zone={zone}
                  className={`zone-btn ${form.zone_before === zone ? 'selected' : ''}`}
                  onClick={() => setField('zone_before', zone)}
                  style={zone === 'outside_area' ? { gridColumn: 'span 2' } : {}}
                >
                  {t(`zone.button.${zone}`)}
                </button>
              ))}
            </div>
          </div>

          <ZoneSelector
            label={t('events.zoneAfter')}
            value={form.zone_after}
            onChange={v => setField('zone_after', v)}
          />

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={form.ball_zone_after !== null}
              onChange={e => setField('ball_zone_after', e.target.checked ? form.zone_after : null)}
            />
            {t('events.ballWentElsewhere')}
          </label>
          <p className="field-hint" style={{ marginTop: '-8px' }}>{t('events.ballWentElsewhereHint')}</p>

          {form.ball_zone_after !== null && (
            <ZoneSelector
              label={t('events.ballZoneAfter')}
              value={form.ball_zone_after}
              onChange={v => setField('ball_zone_after', v)}
            />
          )}

          <div className="field-group">
            <label className="field-label">{t('events.outcome')}</label>
            <div className="btn-group">
              <button
                className={`btn-option ${form.outcome === 'success' ? 'selected' : ''}`}
                onClick={() => setField('outcome', 'success')}
                style={form.outcome === 'success' ? { background: '#dcfce7', borderColor: '#16a34a', color: '#15803d' } : {}}
              >
                {t('events.success')}
              </button>
              <button
                className={`btn-option ${form.outcome === 'fail' ? 'selected' : ''}`}
                onClick={() => setField('outcome', 'fail')}
                style={form.outcome === 'fail' ? { background: '#fee2e2', borderColor: '#dc2626', color: '#991b1b' } : {}}
              >
                {t('events.fail')}
              </button>
            </div>
          </div>

          <div className="btn-row">
            <button className="confirm-btn" style={{ flex: 1 }} onClick={confirmEvent}>
              {editIdx !== null ? t('events.update') : t('events.add')}
            </button>
            <button className="cancel-btn" onClick={() => { setShowForm(false); setEditIdx(null) }}>
              {editIdx !== null ? t('events.cancel') : t('events.done')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
