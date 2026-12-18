import { useEffect, useState } from 'react'
import { api } from './api'
import { useI18n } from './i18n'
import LanguageSwitch from './components/LanguageSwitch'
import MetadataSection  from './components/MetadataSection'
import ContextSection   from './components/ContextSection'
import ExecutionSection from './components/ExecutionSection'
import EventsSection    from './components/EventsSection'
import OutcomeSection   from './components/OutcomeSection'
import PitchDiagram     from './components/PitchDiagram'
import InsightsView     from './components/InsightsView'
import HistoryView      from './components/HistoryView'

// ── Initial state ──────────────────────────────────────────────────────────────
const INIT_META = {
  sppi_id:        '',
  match_id:       '',
  competition:    '',
  season:         '',
  home_team:      '',
  away_team:      '',
  attacking_team: '',
  defending_team: '',
  attacking_coach: '',
}

// Fields that genuinely describe the match, not the corner — kept across saves so the
// annotator isn't retyping them for every phase. Everything else in INIT_META (the SPPI ID,
// which team is attacking, the coach) is specific to one corner.
const MATCH_LEVEL_FIELDS = ['match_id', 'competition', 'season', 'home_team', 'away_team']

// A ready-to-use next ID, so leaving it untyped is the easy path rather than a gap the
// annotator has to fill. Still just a suggestion — the field stays editable.
function nextSppiId(matchId, seq) {
  return matchId.trim() ? `${matchId.trim()}_${String(seq).padStart(2, '0')}` : ''
}

// Reduces the annotator's own recent saves (newest first, as the API returns them) to
// distinct matches, keeping the freshest field values and a per-match corner count — so
// picking one up later can suggest the next SPPI ID without colliding with earlier ones.
function deriveRecentMatches(annotations) {
  const byMatch = new Map()
  for (const a of annotations) {
    const { metadata } = a.payload
    const key = a.match_id || `${metadata.home_team}|${metadata.away_team}|${metadata.competition}`
    const existing = byMatch.get(key)
    if (existing) existing.count += 1
    else byMatch.set(key, {
      matchId:     a.match_id,
      competition: metadata.competition,
      season:      metadata.season,
      homeTeam:    metadata.home_team,
      awayTeam:    metadata.away_team,
      count:       1,
    })
  }
  return [...byMatch.values()].slice(0, 6)
}

function continueSameMatch(meta, nextSeq) {
  return {
    ...INIT_META,
    ...Object.fromEntries(MATCH_LEVEL_FIELDS.map(field => [field, meta[field]])),
    sppi_id: nextSppiId(meta.match_id, nextSeq),
  }
}

const INIT_CTX = {
  minute:      '',
  period:      '1',
  score_home:  0,
  score_away:  0,
}

const INIT_EXEC = {
  executors:    [{ jersey_number: '', role: 'primary' }],
  hasSignal:    false,
  signal: {
    signaler: { jersey_number: '', location: 'near_post' },
    gesture:  'one_arm_up',
    gesture_side: null,
  },
  foot:          'right',
  delivery_type: 'inswinger',
  target_zone:   'near_post',
  corner_side:   'right',
}

const INIT_OUTCOME = {
  termination_type:  'cleared',
  termination_zone:  'outside_area',
  final_action:      'clearance',
  final_player:      { jersey_number: '', team: 'defending' },
  // While true, Final Action/Final Player are kept in sync with the last recorded event,
  // instead of asking the annotator to re-enter the same thing — see the App effect below.
  autoFinal:         true,
  hasSpawned:        false,
  spawned_instance:  '',
  hasParent:         false,
  parent_instance:   '',
}

const SECTIONS = [
  { id: 'metadata' },
  { id: 'context' },
  { id: 'execution' },
  { id: 'events' },
  { id: 'outcome' },
]

const VIEWS = ['record', 'insights', 'history']

// ── JSON builder ───────────────────────────────────────────────────────────────
function buildSppi(meta, ctx, exec, events, outcome) {
  const executors = exec.executors
    .filter(e => e.jersey_number !== '')
    .map(e => ({
      jersey_number: parseInt(e.jersey_number),
      player_id:     null,
      role:          e.role,
    }))

  const signal = exec.hasSignal
    ? {
        signaler: {
          jersey_number: exec.signal.signaler.jersey_number
            ? parseInt(exec.signal.signaler.jersey_number)
            : null,
          player_id: null,
          location:  exec.signal.signaler.location,
        },
        gesture: exec.signal.gesture,
        gesture_side: exec.signal.gesture_side ?? null,
        // Always the delivery's own target zone — see ExecutionSection for why the UI no
        // longer asks the annotator to predict where the signal was "aimed" separately.
        target:  exec.target_zone,
      }
    : null

  return {
    metadata: {
      sppi_id:        meta.sppi_id  || `SPPI_${Date.now()}`,
      match_id:       meta.match_id.trim() || `MATCH_${Date.now()}`,
      source:         'manual',
      timestamp:      Math.floor(Date.now() / 1000),
      competition:    meta.competition,
      season:         meta.season,
      home_team:      meta.home_team,
      away_team:      meta.away_team,
      attacking_team: meta.attacking_team,
      defending_team: meta.defending_team,
      attacking_coach: meta.attacking_coach.trim() || null,
    },
    context: {
      minute:         parseInt(ctx.minute) || 0,
      period:         ctx.period,
      score_home:     parseInt(ctx.score_home) || 0,
      score_away:     parseInt(ctx.score_away) || 0,
      set_piece_type: 'corner',
      corner_side:    exec.corner_side,
    },
    execution: {
      executors,
      signal,
      foot:          exec.foot,
      delivery_type: exec.delivery_type,
      target_zone:   exec.target_zone,
    },
    events: events.map((ev, i) => ({
      sequence_index: i + 1,
      player: {
        jersey_number: ev.jersey_number ? parseInt(ev.jersey_number) : null,
        team:          ev.team,
        zone_before:   ev.zone_before,
        zone_after:    ev.zone_after,
        ball_zone_after: ev.ball_zone_after ?? null,
        action_type:   ev.action_type,
        outcome:       ev.outcome,
      },
    })),
    outcome: {
      termination_type: outcome.termination_type,
      termination_zone: outcome.termination_zone,
      final_action:     outcome.final_action,
      final_player: {
        jersey_number: outcome.final_player.jersey_number
          ? parseInt(outcome.final_player.jersey_number)
          : null,
        team: outcome.final_player.team,
      },
      spawned_instance: outcome.hasSpawned && outcome.spawned_instance
        ? outcome.spawned_instance
        : null,
      parent_instance:  outcome.hasParent && outcome.parent_instance
        ? outcome.parent_instance
        : null,
    },
  }
}

// The inverse of buildSppi: turns a saved SPPI instance back into the five pieces of form
// state, for History's "edit" action. Numbers that the form renders as text inputs (jersey
// numbers, the minute) come back as strings; everything else is a direct reverse mapping.
function sppiToFormState(sppi) {
  const { metadata, context, execution, events, outcome } = sppi

  const meta = {
    sppi_id:         metadata.sppi_id,
    match_id:        metadata.match_id,
    competition:      metadata.competition,
    season:          metadata.season,
    home_team:       metadata.home_team,
    away_team:       metadata.away_team,
    attacking_team:  metadata.attacking_team,
    defending_team:  metadata.defending_team,
    attacking_coach: metadata.attacking_coach ?? '',
  }

  const ctx = {
    minute:     String(context.minute),
    period:     context.period,
    score_home: context.score_home,
    score_away: context.score_away,
  }

  const executors = execution.executors.map(e => ({ jersey_number: String(e.jersey_number), role: e.role }))
  const hasSignal = execution.signal !== null
  const signal = hasSignal
    ? {
        signaler: {
          jersey_number: execution.signal.signaler.jersey_number != null ? String(execution.signal.signaler.jersey_number) : '',
          location:      execution.signal.signaler.location,
        },
        gesture:      execution.signal.gesture,
        gesture_side: execution.signal.gesture_side ?? null,
        // No `target` here — it's always re-derived from target_zone at save time (see
        // buildSppi), so there's nothing of the old record's signal.target left to restore.
      }
    : INIT_EXEC.signal

  const exec = {
    executors: executors.length ? executors : INIT_EXEC.executors,
    hasSignal,
    signal,
    foot:          execution.foot,
    delivery_type: execution.delivery_type,
    target_zone:   execution.target_zone,
    corner_side:   context.corner_side,
  }

  const formEvents = events
    .slice()
    .sort((a, b) => a.sequence_index - b.sequence_index)
    .map(ev => ({
      jersey_number: ev.player.jersey_number != null ? String(ev.player.jersey_number) : '',
      team:          ev.player.team,
      zone_before:   ev.player.zone_before,
      zone_after:    ev.player.zone_after,
      ball_zone_after: ev.player.ball_zone_after ?? null,
      action_type:   ev.player.action_type,
      outcome:       ev.player.outcome,
    }))

  const formOutcome = {
    termination_type: outcome.termination_type,
    termination_zone: outcome.termination_zone,
    final_action:     outcome.final_action,
    final_player: {
      jersey_number: outcome.final_player.jersey_number != null ? String(outcome.final_player.jersey_number) : '',
      team:          outcome.final_player.team,
    },
    // Loading a saved record shows exactly what was saved — the auto-fill-from-last-event
    // effect must not immediately overwrite it the moment events are set below.
    autoFinal:        false,
    hasSpawned:       outcome.spawned_instance != null,
    spawned_instance: outcome.spawned_instance ?? '',
    hasParent:        outcome.parent_instance != null,
    parent_instance:  outcome.parent_instance ?? '',
  }

  return { meta, ctx, exec, events: formEvents, outcome: formOutcome }
}

// ── Validation ─────────────────────────────────────────────────────────────────
// Returns the app.missing.* keys of the required fields that are still empty.
function getEmptyFields(meta, ctx, exec, events) {
  const missing = []
  // sppi_id and match_id are deliberately not required here — both are auto-generated
  // (nextSppiId, and the MATCH_<timestamp> fallback in buildSppi) when left blank.
  if (!meta.competition.trim())                missing.push('competition')
  if (!meta.season.trim())                     missing.push('season')
  if (!meta.home_team.trim())                  missing.push('homeTeam')
  if (!meta.away_team.trim())                  missing.push('awayTeam')
  if (!meta.attacking_team.trim())             missing.push('attackingTeam')
  if (!meta.defending_team.trim())             missing.push('defendingTeam')
  if (!String(ctx.minute).trim())              missing.push('minute')
  if (!exec.executors[0]?.jersey_number)       missing.push('executorJersey')
  if (events.length === 0)                     missing.push('events')
  return missing
}

function downloadJson(json) {
  const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href     = url
  a.download = `${json.metadata.sppi_id}_${json.metadata.match_id.trim() || 'unknown'}.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

// ── App ────────────────────────────────────────────────────────────────────────
export default function App({ user, onLogout }) {
  const { t, errorMessage } = useI18n()
  const [view,        setView]        = useState('record')
  const [active,      setActive]      = useState('metadata')
  const [meta,        setMeta]        = useState(INIT_META)
  const [ctx,         setCtx]         = useState(INIT_CTX)
  const [exec,        setExec]        = useState(INIT_EXEC)
  const [events,      setEvents]      = useState([])
  const [outcome,     setOutcome]     = useState(INIT_OUTCOME)
  const [showConfirm, setShowConfirm] = useState(false)
  const [validated,   setValidated]   = useState(false)
  const [emptyFields, setEmptyFields] = useState([])
  const [saving,      setSaving]      = useState(false)
  const [saveError,   setSaveError]   = useState(null)
  const [savedNotice, setSavedNotice] = useState('')
  const [suggestions, setSuggestions] = useState({ teams: [], coaches: [] })
  const [recentMatches, setRecentMatches] = useState([])
  // The id of the annotation being edited from History, or null when filling in a new corner.
  const [editingId,   setEditingId]   = useState(null)
  // Suggests the next corner's SPPI ID (see nextSppiId) — advances only when a NEW corner
  // is actually saved, and resets when the annotator starts a different match.
  const [cornerSeq,   setCornerSeq]   = useState(1)
  // The routine (not the players) from the last corner actually saved this session — lets
  // "Same as last corner" reuse it when a team repeats the same set-up, without ever copying
  // jersey numbers (those are per-player, not per-routine, and belong in fresh each time).
  const [lastRoutine, setLastRoutine] = useState(null)

  const loadSuggestions = () =>
    Promise.all([api.groups('team'), api.groups('coach'), api.annotations(50)])
      .then(([teams, coaches, { annotations }]) => {
        setSuggestions({
          teams:   teams.groups.map(g => g.name),
          coaches: coaches.groups.map(g => g.name),
        })
        setRecentMatches(deriveRecentMatches(annotations))
      })
      .catch(() => {})

  useEffect(() => { loadSuggestions() }, [])

  // Keeps Outcome's Final Action/Final Player mirrored to the last event, so the annotator
  // never has to type the same ball contact twice — only re-runs when events change or
  // autoFinal itself flips (manual edit turns it off; "use last event again" turns it back on).
  useEffect(() => {
    if (!outcome.autoFinal) return
    const last = events.at(-1)
    // Where the ball itself ended up, if that was recorded separately from the acting
    // player's own position (e.g. a shooter stands his ground at the penalty spot while the
    // shot travels toward near_post) — see EventsSection's ball_zone_after field.
    const lastBallZone = last && (last.ball_zone_after ?? last.zone_after)
    // A goal or a foul settles Termination Type outright; the ball leaving the field on a
    // failed action does too (T2). Anything else leaves whatever Termination Type is already
    // set — 'cleared' stays the sensible default for a routine clearance/block/touch.
    const inferredTermination = !last ? null
      : last.action_type === 'goal' ? 'goal'
      : last.action_type === 'foul' ? 'foul'
      : last.outcome === 'fail' && lastBallZone === 'outside_area' ? 'out_of_play'
      : null
    setOutcome(o => ({
      ...o,
      final_action: last ? last.action_type : INIT_OUTCOME.final_action,
      final_player: last
        ? { jersey_number: last.jersey_number, team: last.team }
        : INIT_OUTCOME.final_player,
      termination_type: inferredTermination ?? o.termination_type,
      // Termination Zone always follows wherever the ball itself was left — by definition
      // that's where the phase ended, so there's never a reason to re-pick it by hand.
      termination_zone: last ? lastBallZone : INIT_OUTCOME.termination_zone,
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, outcome.autoFinal])

  const handleSaveAttempt = () => {
    setValidated(true)
    const errors = getEmptyFields(meta, ctx, exec, events)
    setEmptyFields(errors)
    setSaveError(null)
    setShowConfirm(true)
  }

  const handleConfirmSave = async () => {
    const json = buildSppi(meta, ctx, exec, events, outcome)
    setSaving(true)
    setSaveError(null)
    try {
      if (editingId) await api.updateAnnotation(editingId, json)
      else           await api.saveAnnotation(json)
    } catch (err) {
      // Keep the form intact so nothing the annotator entered is lost.
      if (err.status === 401) return onLogout()
      setSaveError(err)
      setSaving(false)
      return
    }
    setSaving(false)
    setSavedNotice(t(editingId ? 'app.updatedNotice' : 'app.savedNotice', { id: json.metadata.sppi_id }))
    setTimeout(() => setSavedNotice(''), 4000)
    const wasEditing = editingId !== null
    // A new corner was just saved: the NEXT suggested id moves on; editing one that already
    // existed doesn't consume a new number.
    const nextSeq = wasEditing ? cornerSeq : cornerSeq + 1
    setCornerSeq(nextSeq)
    // Use the match_id actually saved (json.metadata.match_id), not the raw form field —
    // if it was left blank, buildSppi already resolved it to a MATCH_<timestamp> fallback,
    // and that's the id the next corner's suggested SPPI ID should build on.
    setMeta(continueSameMatch({ ...meta, match_id: json.metadata.match_id }, nextSeq))
    setCtx(INIT_CTX)
    setLastRoutine({
      corner_side:   exec.corner_side,
      foot:          exec.foot,
      delivery_type: exec.delivery_type,
      target_zone:   exec.target_zone,
      hasSignal:     exec.hasSignal,
      gesture:       exec.signal.gesture,
      gesture_side:  exec.signal.gesture_side,
      signaler_location: exec.signal.signaler.location,
    })
    setExec(INIT_EXEC)
    setEvents([])
    setOutcome(INIT_OUTCOME)
    setActive('metadata')
    setValidated(false)
    setShowConfirm(false)
    setEmptyFields([])
    setEditingId(null)
    loadSuggestions()
    // An edit came from History — go back there so the change is visible immediately.
    if (wasEditing) setView('history')
  }

  const handleExportJson = () => downloadJson(buildSppi(meta, ctx, exec, events, outcome))

  // Loads a saved record from History back into the form for editing.
  const handleEdit = record => {
    const { meta: m, ctx: c, exec: e, events: ev, outcome: o } = sppiToFormState(record.payload)
    setMeta(m)
    setCtx(c)
    setExec(e)
    setEvents(ev)
    setOutcome(o)
    setEditingId(record.id)
    setView('record')
    setActive('metadata')
    setValidated(false)
    setEmptyFields([])
    setSaveError(null)
  }

  const handleCancelEdit = () => {
    setMeta(continueSameMatch(meta, cornerSeq))
    setCtx(INIT_CTX)
    setExec(INIT_EXEC)
    setEvents([])
    setOutcome(INIT_OUTCOME)
    setActive('metadata')
    setValidated(false)
    setEmptyFields([])
    setEditingId(null)
    setView('history')
  }

  // Reuses a match the annotator has already recorded corners for (from History, via
  // recentMatches), instead of retyping competition/season/home/away for a fixture that
  // recurs across sessions — "continue same match" only covers the current browser tab.
  const handlePickMatch = match => {
    const seq = match.count + 1
    setCornerSeq(seq)
    setMeta({
      ...INIT_META,
      match_id:    match.matchId ?? '',
      competition: match.competition,
      season:      match.season,
      home_team:   match.homeTeam,
      away_team:   match.awayTeam,
      sppi_id:     nextSppiId(match.matchId ?? '', seq),
    })
  }

  // Applies the last saved corner's routine, left to the annotator to invoke deliberately —
  // this is reusing what was just entered, not predicting from historical frequency, so it
  // carries none of the "don't bias the annotation" risk that a statistics-based default would.
  const handleCopyRoutine = () => {
    if (!lastRoutine) return
    setExec(e => ({
      ...e,
      corner_side:   lastRoutine.corner_side,
      foot:          lastRoutine.foot,
      delivery_type: lastRoutine.delivery_type,
      target_zone:   lastRoutine.target_zone,
      hasSignal:     lastRoutine.hasSignal,
      signal: {
        ...e.signal,
        gesture:      lastRoutine.gesture,
        gesture_side: lastRoutine.gesture_side,
        signaler:     { ...e.signal.signaler, location: lastRoutine.signaler_location },
      },
    }))
  }

  const totalEvents = events.length
  const hasSppiId   = meta.sppi_id.trim() !== ''

  const activeIdx = SECTIONS.findIndex(s => s.id === active)

  const stepElements = []
  SECTIONS.forEach((s, i) => {
    const isDone    = i < activeIdx
    const isCurrent = i === activeIdx
    if (i > 0) {
      stepElements.push(
        <div
          key={`conn-${i}`}
          className={`step-connector${i <= activeIdx ? ' step-connector--lit' : ''}`}
        />
      )
    }
    stepElements.push(
      <button
        key={s.id}
        className={`step${isCurrent ? ' step--current' : ''}${isDone ? ' step--done' : ''}`}
        onClick={() => setActive(s.id)}
      >
        <div className="step-circle">
          {isDone ? '✓' : i + 1}
        </div>
        <span className="step-label">{t(`app.sections.${s.id}`)}</span>
        {s.id === 'events' && events.length > 0 && (
          <span className="step-event-badge">{events.length}</span>
        )}
      </button>
    )
  })

  return (
    <div className="app">

      {/* ── Header ── */}
      <header className="app-header">
        <div className="header-brand">
          <span className="brand-pill">SPPI</span>
          <span className="brand-title">{t('site.name')}</span>
        </div>

        <nav className="header-nav" aria-label={t('app.viewsLabel')}>
          {VIEWS.map(id => (
            <button
              key={id}
              className={`header-tab${view === id ? ' header-tab--active' : ''}`}
              aria-current={view === id ? 'page' : undefined}
              onClick={() => setView(id)}
            >
              {t(`app.tabs.${id}`)}
            </button>
          ))}
        </nav>

        <div className="header-right">
          {savedNotice && <span className="header-notice" role="status">{savedNotice}</span>}
          {view === 'record' && (
            <span className="header-status">
              {totalEvents > 0 ? t('app.eventsRecorded', { n: totalEvents }) : t('app.noEvents')}
              {hasSppiId && `  ·  ${meta.sppi_id}`}
            </span>
          )}

          {view === 'record' && (
            <button className="save-btn" onClick={handleSaveAttempt}>
              <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
                <path d="M8 12l-4.5-4.5 1.06-1.06L7.5 9.38V2h1v7.38l2.94-2.94 1.06 1.06L8 12z"/>
                <path d="M2 13h12v1H2z"/>
              </svg>
              {t('app.save')}
            </button>
          )}

          <LanguageSwitch />
          <a className="header-help" href="/help" target="_blank" rel="noopener noreferrer">{t('app.help')}</a>
          <span className="header-user">{user.displayName}</span>
          <button className="header-logout" onClick={onLogout}>{t('app.signOut')}</button>
        </div>
      </header>

      {/* ── Body ── */}
      {view === 'insights' && <InsightsView />}
      {view === 'history'  && <HistoryView onEdit={handleEdit} />}
      {view === 'record' && <div className="app-body">

        {/* ── Form panel ── */}
        <div className="form-panel">
          {editingId && (
            <div className="editing-banner">
              <p>{t('app.editingBanner', { id: meta.sppi_id })}</p>
              <button type="button" className="link-btn" onClick={handleCancelEdit}>{t('app.cancelEdit')}</button>
            </div>
          )}
          <nav className="step-bar">
            {stepElements}
          </nav>

          <div className="section-content">
            {active === 'metadata'  && <MetadataSection  data={meta}    onChange={setMeta}    validated={validated} suggestions={suggestions} recentMatches={recentMatches} onPickMatch={handlePickMatch} onNewMatch={() => { setMeta(INIT_META); setCornerSeq(1) }} />}
            {active === 'context'   && <ContextSection   data={ctx}     onChange={setCtx}     validated={validated} />}
            {active === 'execution' && <ExecutionSection data={exec}    onChange={setExec}    validated={validated} hasLastRoutine={lastRoutine !== null} onCopyRoutine={handleCopyRoutine} />}
            {active === 'events'    && <EventsSection    events={events} onChange={setEvents} executorJerseys={exec.executors.map(e => e.jersey_number).filter(Boolean)} />}
            {active === 'outcome'   && <OutcomeSection   data={outcome} onChange={setOutcome} onSave={handleSaveAttempt} hasEvents={events.length > 0} />}
          </div>
        </div>

        {/* ── Pitch panel ── */}
        <div className="pitch-panel">
          <PitchDiagram events={events} execution={exec} onExecChange={setExec} />
        </div>

      </div>}

      {/* ── Confirmation modal ── */}
      {showConfirm && (
        <div
          className="modal-overlay"
          onClick={e => e.target === e.currentTarget && setShowConfirm(false)}
        >
          <div className="modal">
            <p className="modal-title">{t(editingId ? 'app.modal.titleEdit' : 'app.modal.title')}</p>

            {emptyFields.length > 0 && (
              <div className="modal-warnings">
                <p className="modal-warn-header">{t('app.modal.missingHeader')}</p>
                <ul className="modal-warn-list">
                  {emptyFields.map(field => (
                    <li key={field} className="modal-warn-item">{t(`app.missing.${field}`)}</li>
                  ))}
                </ul>
              </div>
            )}

            {saveError && (
              <div className="modal-warnings" role="alert">
                <p className="modal-warn-header">{errorMessage(saveError)}</p>
                <ul className="modal-warn-list">
                  {(saveError.details ?? []).map(d => (
                    <li key={d} className="modal-warn-item">{d}</li>
                  ))}
                </ul>
              </div>
            )}

            <p className="modal-message">{t(editingId ? 'app.modal.messageEdit' : 'app.modal.message', { id: meta.sppi_id })}</p>

            <div className="modal-actions">
              <button className="cancel-btn" onClick={handleExportJson} disabled={saving}>
                {t('app.modal.download')}
              </button>
              <button className="cancel-btn" onClick={() => setShowConfirm(false)} disabled={saving}>
                {t('app.modal.cancel')}
              </button>
              <button
                className="confirm-btn"
                style={{ width: 'auto', padding: '10px 24px' }}
                onClick={handleConfirmSave}
                disabled={saving}
              >
                {saving
                  ? t('app.modal.saving')
                  : editingId
                    ? t('app.modal.update')
                    : emptyFields.length > 0 ? t('app.modal.saveAnyway') : t('app.modal.saveClear')}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
