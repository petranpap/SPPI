import ZoneSelector from './ZoneSelector'
import { useI18n } from '../i18n'

const TERMINATION_TYPES = ['goal', 'out_of_play', 'cleared', 'foul']
const ACTION_TYPES = ['header', 'shot', 'pass', 'clearance', 'block', 'touch', 'save', 'woodwork', 'foul']

export default function OutcomeSection({ data, onChange, onSave, hasEvents }) {
  const { t } = useI18n()
  const set = (field, value) => onChange({ ...data, [field]: value })
  // Editing Final Action/Final Player/Termination Type by hand detaches them from the
  // auto-sync with the last event (which otherwise also sets Termination Type for a goal
  // or a foul — see App.jsx); "use last event again" (below) reattaches it.
  const setFinalAction = action => onChange({ ...data, final_action: action, autoFinal: false })
  const setFinalPlayer = (field, value) =>
    onChange({ ...data, final_player: { ...data.final_player, [field]: value }, autoFinal: false })
  const setTerminationType = type => onChange({ ...data, termination_type: type, autoFinal: false })
  const setTerminationZone = zone => onChange({ ...data, termination_zone: zone, autoFinal: false })
  const resumeAuto = () => onChange({ ...data, autoFinal: true })
  const autoBadge = data.autoFinal && hasEvents && <span className="field-optional">· {t('outcome.finalActionAuto')}</span>

  return (
    <div>
      <p className="section-title">{t('outcome.title')}</p>
      <p className="field-hint" style={{ marginBottom: '16px' }}>{t('outcome.intro')}</p>

      {/* Termination type */}
      <div className="field-group">
        <label className="field-label">{t('outcome.terminationType')} {autoBadge}</label>
        <div className="btn-group">
          {TERMINATION_TYPES.map(type => (
            <button
              key={type}
              className={`btn-option ${data.termination_type === type ? 'selected' : ''}`}
              onClick={() => setTerminationType(type)}
            >
              {t(`outcome.termination.${type}`)}
            </button>
          ))}
        </div>
      </div>

      {/* Termination zone */}
      <ZoneSelector
        label={<>{t('outcome.terminationZone')} {autoBadge}</>}
        value={data.termination_zone}
        onChange={setTerminationZone}
      />

      {/* Final action */}
      <div className="field-group">
        <label className="field-label">
          {t('outcome.finalAction')}
          {autoBadge}
        </label>
        <div className="btn-group">
          {ACTION_TYPES.map(action => (
            <button
              key={action}
              className={`btn-option ${data.final_action === action ? 'selected' : ''}`}
              onClick={() => setFinalAction(action)}
            >
              {t(`action.${action}`)}
            </button>
          ))}
        </div>
        {!data.autoFinal && hasEvents && (
          <button className="link-btn" style={{ marginTop: '6px', fontSize: '11px' }} onClick={resumeAuto}>
            {t('outcome.finalActionReset')}
          </button>
        )}
      </div>

      <div className="divider" />

      {/* Final player */}
      <label className="field-label" style={{ marginBottom: '10px', display: 'block' }}>
        {t('outcome.finalPlayer')}
        {autoBadge}
      </label>

      <div className="field-row">
        <div className="field-group">
          <label className="field-label">{t('outcome.jersey')}</label>
          <input
            className="field-input"
            type="number"
            min="1"
            max="99"
            placeholder="#"
            value={data.final_player.jersey_number}
            onChange={e => setFinalPlayer('jersey_number', e.target.value)}
          />
        </div>
        <div className="field-group">
          <label className="field-label">{t('outcome.team')}</label>
          <div className="btn-group" style={{ flexDirection: 'column', gap: '5px' }}>
            {['attacking', 'defending'].map(team => (
              <button
                key={team}
                className={`btn-option ${data.final_player.team === team ? 'selected' : ''}`}
                onClick={() => setFinalPlayer('team', team)}
                style={{ fontSize: '11px' }}
              >
                {t(`team.${team}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="divider" />

      {/* Spawned instance */}
      <div className="toggle-row">
        <span className="toggle-label">{t('outcome.spawned')}</span>
        <button
          className={`toggle-btn ${data.hasSpawned ? 'on' : ''}`}
          onClick={() => set('hasSpawned', !data.hasSpawned)}
        />
      </div>
      {data.hasSpawned && (
        <div className="field-group">
          <label className="field-label">{t('outcome.spawnedId')}</label>
          <input
            className="field-input"
            value={data.spawned_instance}
            onChange={e => set('spawned_instance', e.target.value)}
            placeholder={t('outcome.spawnedPlaceholder')}
          />
        </div>
      )}
      {!data.hasSpawned && (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '12px', marginTop: '-4px' }}>
          {t('outcome.spawnedHint')}
        </p>
      )}

      {/* Parent instance */}
      <div className="toggle-row">
        <span className="toggle-label">{t('outcome.parent')}</span>
        <button
          className={`toggle-btn ${data.hasParent ? 'on' : ''}`}
          onClick={() => set('hasParent', !data.hasParent)}
        />
      </div>
      {data.hasParent && (
        <div className="field-group">
          <label className="field-label">{t('outcome.parentId')}</label>
          <input
            className="field-input"
            value={data.parent_instance}
            onChange={e => set('parent_instance', e.target.value)}
            placeholder={t('outcome.parentPlaceholder')}
          />
        </div>
      )}
      {!data.hasParent && (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '-4px' }}>
          {t('outcome.parentHint')}
        </p>
      )}

      <div className="divider" />

      <button className="confirm-btn" onClick={onSave}>
        {t('outcome.save')}
      </button>
    </div>
  )
}
