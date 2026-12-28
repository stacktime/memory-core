import { audit } from './db.mjs'

const unique = (values) => [...new Set(values.filter(Boolean))]

export function planCleanup(db, { workspaces = [], conversations = [], persons = [] } = {}) {
  const workspaceList = unique(workspaces)
  const conversationList = unique(conversations)
  const personList = unique(persons)
  if (workspaceList.length + conversationList.length + personList.length === 0) {
    throw new Error('specify at least one workspace, conversation, or person')
  }

  const where = []
  const params = []
  if (workspaceList.length) {
    where.push(`workspace_key IN (${workspaceList.map(() => '?').join(',')})`)
    params.push(...workspaceList)
  }
  if (conversationList.length) {
    where.push(`conversation_id IN (${conversationList.map(() => '?').join(',')})`)
    params.push(...conversationList)
  }
  const scope = where.length ? where.join(' OR ') : '0'

  const episodes = db
    .prepare(`SELECT id, title, workspace_key, conversation_id FROM episode WHERE ${scope}`)
    .all(...params)
  const inbox = db
    .prepare(`SELECT event_id, workspace_key, conversation_id FROM inbox WHERE ${scope}`)
    .all(...params)

  let personRows = []
  if (personList.length) {
    personRows = db
      .prepare(`SELECT id, canonical FROM person WHERE canonical IN (${personList.map(() => '?').join(',')})`)
      .all(...personList)
  }

  const affectedWorkspaces = unique([
    ...episodes.map((row) => row.workspace_key),
    ...inbox.map((row) => row.workspace_key),
  ])

  return {
    episodes: episodes.length,
    inbox: inbox.length,
    persons: personRows.length,
    episodeIds: episodes.map((row) => row.id),
    eventIds: inbox.map((row) => row.event_id),
    personIds: personRows.map((row) => row.id),
    affectedWorkspaces,
    sampleEpisodes: episodes.slice(0, 10).map((row) => ({
      id: row.id,
      title: row.title,
      workspaceKey: row.workspace_key,
      conversationId: row.conversation_id,
    })),
    samplePersons: personRows.map((row) => row.canonical),
  }
}

export function applyCleanup(db, plan) {
  db.exec('BEGIN')
  try {
    let deletedEpisodes = 0
    for (const episodeId of plan.episodeIds) {
      db.prepare('DELETE FROM episode_fts WHERE episode_id = ?').run(episodeId)
      db.prepare('DELETE FROM reflection WHERE episode_id = ?').run(episodeId)
      db.prepare('DELETE FROM episode_person WHERE episode_id = ?').run(episodeId)
      db.prepare('DELETE FROM edge WHERE provenance_episode = ?').run(episodeId)
      deletedEpisodes += db.prepare('DELETE FROM episode WHERE id = ?').run(episodeId).changes
    }

    let deletedInbox = 0
    for (const eventId of plan.eventIds) {
      db.prepare('DELETE FROM inbox_fts WHERE event_id = ?').run(eventId)
      deletedInbox += db.prepare('DELETE FROM inbox WHERE event_id = ?').run(eventId).changes
    }

    let deletedPersons = 0
    for (const personId of plan.personIds) {
      db.prepare('DELETE FROM episode_person WHERE person_id = ?').run(personId)
      deletedPersons += db.prepare('DELETE FROM person WHERE id = ?').run(personId).changes
    }

    for (const workspace of plan.affectedWorkspaces) {
      db.prepare('DELETE FROM digest WHERE workspace_key = ?').run(workspace)
    }

    audit(db, 'cleanup', 'maintenance', {
      episodes: deletedEpisodes,
      inbox: deletedInbox,
      persons: deletedPersons,
      workspaces: plan.affectedWorkspaces,
    })
    db.exec('COMMIT')
    return { episodes: deletedEpisodes, inbox: deletedInbox, persons: deletedPersons }
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
